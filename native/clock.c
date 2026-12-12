// EasyLauncher's process-local clock. No HYOL or original launcher's code/binary is used.
#include "common.h"
#include "vendor/minhook/include/MinHook.h"
#include <sddl.h>
#include <math.h>
#include <stdatomic.h>

#define SCALED_CLOCK INT64_MIN

typedef BOOL (WINAPI *QpcFn)(LARGE_INTEGER *);
typedef ULONGLONG (WINAPI *Tick64Fn)(void);
typedef DWORD (WINAPI *Tick32Fn)(void);
static QpcFn real_qpc;
static Tick64Fn real_tick64;
static Tick32Fn real_tick32, real_time;
static SRWLOCK clock_lock = SRWLOCK_INIT;
static LONGLONG origin, frequency;
static _Atomic int64_t anchor_real, anchor_virtual;
static _Atomic uint64_t clock_version;
static ULONGLONG origin_tick64;
static DWORD origin_tick32, origin_time, owner_pid;
static _Atomic double rate = 1;
// At 1x, all four hooks use the real QPC plus the accumulated virtual offset.
// x64 atomic reads of this value do not take the clock lock.
static _Atomic int64_t clock_offset;
static _Atomic int64_t hits;
static int hooks;
static HANDLE owner_handle;

static LONGLONG project(LONGLONG now, LONGLONG base, LONGLONG virtual_base, double factor) {
    return virtual_base + (LONGLONG)((double)(now - base) * factor);
}
static LONGLONG virtual_now(void) {
    LARGE_INTEGER now;
    // Sample QPC inside one published mapping. A concurrent rate change
    // invalidates the sample even if it later restores the same rate.
    for (int attempt = 0; attempt < 2; ++attempt) {
        uint64_t version = atomic_load_explicit(&clock_version, memory_order_acquire);
        if (version & 1) break;
        int64_t offset = atomic_load_explicit(&clock_offset, memory_order_relaxed);
        double factor = 1;
        int64_t base = 0, virtual_base = 0;
        if (offset == SCALED_CLOCK) {
            factor = atomic_load_explicit(&rate, memory_order_relaxed);
            base = atomic_load_explicit(&anchor_real, memory_order_relaxed);
            virtual_base = atomic_load_explicit(&anchor_virtual, memory_order_relaxed);
        }
        real_qpc(&now);
        atomic_thread_fence(memory_order_acquire);
        if (atomic_load_explicit(&clock_version, memory_order_relaxed) != version) continue;
        if (offset != SCALED_CLOCK) return now.QuadPart + offset;
        atomic_fetch_add_explicit(&hits, 1, memory_order_relaxed);
        return project(now.QuadPart, base, virtual_base, factor);
    }
    AcquireSRWLockShared(&clock_lock);
    real_qpc(&now);
    double factor = atomic_load_explicit(&rate, memory_order_relaxed);
    LONGLONG value = factor == 1 ? now.QuadPart + atomic_load_explicit(&clock_offset, memory_order_relaxed) :
        project(now.QuadPart, atomic_load_explicit(&anchor_real, memory_order_relaxed), atomic_load_explicit(&anchor_virtual, memory_order_relaxed), factor);
    if (factor != 1) atomic_fetch_add_explicit(&hits, 1, memory_order_relaxed);
    ReleaseSRWLockShared(&clock_lock);
    return value;
}
static void set_rate(double next) {
    AcquireSRWLockExclusive(&clock_lock);
    double previous = atomic_load_explicit(&rate, memory_order_relaxed);
    if (next != previous) {
        // Mark the mapping incomplete before sampling the boundary. The new
        // mapping starts at the old mapping's value at that same instant.
        atomic_fetch_add_explicit(&clock_version, 1, memory_order_seq_cst);
        LARGE_INTEGER now; real_qpc(&now);
        int64_t base = atomic_load_explicit(&anchor_real, memory_order_relaxed);
        int64_t virtual_base = atomic_load_explicit(&anchor_virtual, memory_order_relaxed);
        int64_t at_change = previous == 1 ? now.QuadPart + atomic_load_explicit(&clock_offset, memory_order_relaxed) :
            project(now.QuadPart, base, virtual_base, previous);
        atomic_store_explicit(&anchor_virtual, at_change, memory_order_relaxed);
        atomic_store_explicit(&anchor_real, now.QuadPart, memory_order_relaxed);
        atomic_store_explicit(&rate, next, memory_order_relaxed);
        atomic_store_explicit(&clock_offset, next == 1 ? at_change - now.QuadPart : SCALED_CLOCK, memory_order_relaxed);
        atomic_fetch_add_explicit(&clock_version, 1, memory_order_release);
    }
    ReleaseSRWLockExclusive(&clock_lock);
}
static BOOL WINAPI hooked_qpc(LARGE_INTEGER *out) {
    if (!out) return real_qpc(out);
    out->QuadPart = virtual_now(); return TRUE;
}
static ULONGLONG elapsed_ms(void) {
    return (ULONGLONG)((double)(virtual_now() - origin) * 1000.0 / (double)frequency);
}
static ULONGLONG WINAPI hooked_tick64(void) {
    return origin_tick64 + elapsed_ms();
}
static DWORD WINAPI hooked_tick32(void) {
    return origin_tick32 + (DWORD)elapsed_ms();
}
static DWORD WINAPI hooked_time(void) {
    return origin_time + (DWORD)elapsed_ms();
}

static LPVOID targets[8];
static BOOL add_hook(HMODULE module, const char *name, LPVOID detour, LPVOID *original) {
    LPVOID target = (LPVOID)GetProcAddress(module, name);
    if (!target) return FALSE;
    for (int i = 0; i < hooks; i++) if (targets[i] == target) return TRUE;
    LPVOID trampoline;
    if (MH_CreateHook(target, detour, &trampoline) != MH_OK) return FALSE;
    if (original) *original = trampoline;
    targets[hooks++] = target;
    return TRUE;
}
static BOOL initialize_clock(void) {
    HMODULE kernel = GetModuleHandleW(L"kernel32.dll");
    HMODULE base = GetModuleHandleW(L"kernelbase.dll");
    HMODULE winmm = LoadLibraryW(L"winmm.dll");
    if (!kernel || !winmm || MH_Initialize() != MH_OK) return FALSE;
    HMODULE qpc_module = base && GetProcAddress(base, "QueryPerformanceCounter") ? base : kernel;
    real_qpc = (QpcFn)(void *)GetProcAddress(qpc_module, "QueryPerformanceCounter");
    real_tick64 = (Tick64Fn)(void *)GetProcAddress(kernel, "GetTickCount64");
    real_tick32 = (Tick32Fn)(void *)GetProcAddress(kernel, "GetTickCount");
    real_time = (Tick32Fn)(void *)GetProcAddress(winmm, "timeGetTime");
    if (!real_qpc || !real_tick64 || !real_tick32 || !real_time) return FALSE;
    LARGE_INTEGER now, freq;
    if (!QueryPerformanceFrequency(&freq) || freq.QuadPart <= 0 || !real_qpc(&now)) return FALSE;
    frequency = freq.QuadPart; origin = now.QuadPart;
    atomic_store_explicit(&anchor_real, origin, memory_order_relaxed);
    atomic_store_explicit(&anchor_virtual, origin, memory_order_relaxed);
    origin_tick64 = real_tick64(); origin_tick32 = real_tick32(); origin_time = real_time();
    if (!add_hook(qpc_module, "QueryPerformanceCounter", (LPVOID)hooked_qpc, (LPVOID *)&real_qpc) ||
        !add_hook(kernel, "GetTickCount64", (LPVOID)hooked_tick64, NULL) ||
        !add_hook(kernel, "GetTickCount", (LPVOID)hooked_tick32, NULL) ||
        !add_hook(winmm, "timeGetTime", (LPVOID)hooked_time, NULL)) {
        MH_Uninitialize(); return FALSE;
    }
    // Kernel32 exports can forward to KernelBase; only hook distinct addresses once.
    if (base) {
        add_hook(base, "QueryPerformanceCounter", (LPVOID)hooked_qpc, NULL);
        add_hook(base, "GetTickCount64", (LPVOID)hooked_tick64, NULL);
        add_hook(base, "GetTickCount", (LPVOID)hooked_tick32, NULL);
    }
    add_hook(kernel, "QueryPerformanceCounter", (LPVOID)hooked_qpc, NULL);
    return MH_EnableHook(MH_ALL_HOOKS) == MH_OK;
}

// Only the launching user and SYSTEM can open this local, per-owner/per-target pipe.
static PSECURITY_DESCRIPTOR pipe_security(void) {
    HANDLE token; DWORD bytes = 0;
    if (!OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &token)) return NULL;
    GetTokenInformation(token, TokenUser, NULL, 0, &bytes);
    TOKEN_USER *user = (TOKEN_USER *)LocalAlloc(LPTR, bytes);
    LPWSTR sid = NULL; PSECURITY_DESCRIPTOR descriptor = NULL;
    if (user && GetTokenInformation(token, TokenUser, user, bytes, &bytes) &&
        ConvertSidToStringSidW(user->User.Sid, &sid)) {
        wchar_t sddl[256]; swprintf(sddl, 256, L"D:P(A;;GA;;;%ls)(A;;GA;;;SY)", sid);
        ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl, SDDL_REVISION_1, &descriptor, NULL);
    }
    if (sid) LocalFree(sid);
    if (user) LocalFree(user);
    CloseHandle(token); return descriptor;
}
static BOOL complete_io(HANDLE pipe, OVERLAPPED *ov, BOOL immediate, DWORD *bytes) {
    if (!immediate) {
        if (GetLastError() != ERROR_IO_PENDING) return FALSE;
        HANDLE wait[] = {ov->hEvent, owner_handle};
        if (WaitForMultipleObjects(2, wait, FALSE, 2500) != WAIT_OBJECT_0) {
            CancelIoEx(pipe, ov); GetOverlappedResult(pipe, ov, bytes, TRUE); return FALSE;
        }
    }
    return GetOverlappedResult(pipe, ov, bytes, FALSE);
}
static DWORD WINAPI serve(LPVOID unused) {
    (void)unused;
    owner_pid = parent_pid(GetCurrentProcessId());
    if (!owner_pid) return 1;
    owner_handle = OpenProcess(SYNCHRONIZE, FALSE, owner_pid);
    PSECURITY_DESCRIPTOR security = pipe_security();
    if (!owner_handle || !security || !initialize_clock()) {
        if (owner_handle) CloseHandle(owner_handle);
        if (security) LocalFree(security);
        return 1;
    }
    wchar_t name[128]; pipe_name(name, 128, owner_pid, GetCurrentProcessId());
    SECURITY_ATTRIBUTES sa = {sizeof(sa), security, FALSE};
    HANDLE pipe = CreateNamedPipeW(name, PIPE_ACCESS_DUPLEX | FILE_FLAG_OVERLAPPED | FILE_FLAG_FIRST_PIPE_INSTANCE,
        PIPE_TYPE_MESSAGE | PIPE_READMODE_MESSAGE | PIPE_WAIT | PIPE_REJECT_REMOTE_CLIENTS, 1, 1024, 256, 0, &sa);
    LocalFree(security);
    if (pipe == INVALID_HANDLE_VALUE) { set_rate(1); CloseHandle(owner_handle); return 1; }
    HANDLE event = CreateEventW(NULL, TRUE, FALSE, NULL);
    if (!event) { CloseHandle(pipe); set_rate(1); CloseHandle(owner_handle); return 1; }
    while (WaitForSingleObject(owner_handle, 0) == WAIT_TIMEOUT) {
        OVERLAPPED ov = {0}; ov.hEvent = event; ResetEvent(event);
        BOOL connected = ConnectNamedPipe(pipe, &ov);
        DWORD error = connected ? ERROR_SUCCESS : GetLastError(), bytes = 0;
        if (error == ERROR_IO_PENDING) {
            HANDLE wait[] = {event, owner_handle};
            if (WaitForMultipleObjects(2, wait, FALSE, INFINITE) != WAIT_OBJECT_0) {
                CancelIoEx(pipe, &ov); GetOverlappedResult(pipe, &ov, &bytes, TRUE); break;
            }
            connected = GetOverlappedResult(pipe, &ov, &bytes, FALSE);
        } else connected = connected || error == ERROR_PIPE_CONNECTED;
        if (!connected) { DisconnectNamedPipe(pipe); continue; }
        char command[128] = {0}, reply[384];
        ZeroMemory(&ov, sizeof(ov)); ov.hEvent = event; ResetEvent(event);
        if (complete_io(pipe, &ov, ReadFile(pipe, command, sizeof(command)-1, NULL, &ov), &bytes)) {
            double requested; int used = 0;
            BOOL valid = !strcmp(command, "status");
            if (sscanf(command, "rate %lf%n", &requested, &used) == 1 && !command[used] &&
                isfinite(requested) && requested >= 0.5 && requested <= 20) {
                set_rate(requested); valid = TRUE;
            }
            // This pipe thread is the only writer of the rate.
            double current = atomic_load_explicit(&rate, memory_order_relaxed);
            LONG64 scaled_hits = atomic_load_explicit(&hits, memory_order_relaxed);
            int size = snprintf(reply, sizeof(reply),
                "{\"ok\":%s,\"ready\":true,\"pid\":%lu,\"owner\":%lu,\"rate\":%.8g,\"hooks\":%d,\"hits\":%lld}",
                valid ? "true" : "false", GetCurrentProcessId(), owner_pid, current, hooks,
                (long long)scaled_hits);
            ZeroMemory(&ov, sizeof(ov)); ov.hEvent = event; ResetEvent(event);
            if (complete_io(pipe, &ov, WriteFile(pipe, reply, (DWORD)size, NULL, &ov), &bytes)) {
                // Acknowledgement avoids discarding a buffered reply on DisconnectNamedPipe.
                char ack;
                ZeroMemory(&ov, sizeof(ov)); ov.hEvent = event; ResetEvent(event);
                complete_io(pipe, &ov, ReadFile(pipe, &ack, 1, NULL, &ov), &bytes);
            }
        }
        DisconnectNamedPipe(pipe);
    }
    set_rate(1); CloseHandle(event); CloseHandle(pipe); CloseHandle(owner_handle); return 0;
}
BOOL WINAPI DllMain(HINSTANCE instance, DWORD reason, LPVOID reserved) {
    (void)reserved;
    if (reason == DLL_PROCESS_ATTACH) {
        DisableThreadLibraryCalls(instance);
        HANDLE worker = CreateThread(NULL, 0, serve, NULL, 0, NULL);
        if (worker) CloseHandle(worker);
    }
    return TRUE;
}
