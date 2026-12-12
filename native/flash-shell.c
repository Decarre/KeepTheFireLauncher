#include <windows.h>

static const WCHAR *commandArguments(const WCHAR *command) {
    if (*command == L'"') {
        ++command;
        while (*command && *command != L'"') ++command;
        if (*command) ++command;
        return command;
    }

    // Flash can pass the full ComSpec path without quoting it, even when it contains spaces.
    const DWORD chars = lstrlenW(command) + 1;
    HANDLE heap = GetProcessHeap();
    WCHAR *image = HeapAlloc(heap, 0, chars * sizeof(WCHAR));
    if (image) {
        const DWORD length = GetModuleFileNameW(NULL, image, chars);
        const BOOL matches = length > 0 && length < chars &&
            (!command[length] || command[length] == L' ' || command[length] == L'\t') &&
            CompareStringOrdinal(command, length, image, length, TRUE) == CSTR_EQUAL;
        HeapFree(heap, 0, image);
        if (matches) return command + length;
    }
    while (*command && *command != L' ' && *command != L'\t') ++command;
    return command;
}

void flashShellEntry(void) {
    WCHAR shell[MAX_PATH + 8];
    UINT length = GetSystemDirectoryW(shell, MAX_PATH);
    if (!length || length >= MAX_PATH) ExitProcess(ERROR_PATH_NOT_FOUND);
    lstrcpyW(shell + length, L"\\cmd.exe");
    length += 8;

    const WCHAR *arguments = commandArguments(GetCommandLineW());
    const WCHAR *text = arguments;
    while (*text == L' ' || *text == L'\t') ++text;
    // Pepper Flash emits this diagnostic during its first initialization.
    const DWORD flags = lstrcmpiW(text, L"/c echo NOT SANDBOXED") == 0 ? CREATE_NO_WINDOW : 0;

    // Keep cmd's original argument text, including quoting and shell operators.
    SIZE_T chars = length + 2 + lstrlenW(arguments) + 1;
    HANDLE heap = GetProcessHeap();
    WCHAR *line = HeapAlloc(heap, 0, chars * sizeof(WCHAR));
    if (!line) ExitProcess(ERROR_NOT_ENOUGH_MEMORY);
    line[0] = L'"';
    lstrcpyW(line + 1, shell);
    line[length + 1] = L'"';
    lstrcpyW(line + length + 2, arguments);

    STARTUPINFOW startup;
    GetStartupInfoW(&startup);
    PROCESS_INFORMATION child;
    if (!SetEnvironmentVariableW(L"ComSpec", shell) ||
        !CreateProcessW(shell, line, NULL, NULL, TRUE, flags, NULL, NULL, &startup, &child)) {
        ExitProcess(GetLastError());
    }
    HeapFree(heap, 0, line);
    CloseHandle(child.hThread);
    DWORD result;
    if (WaitForSingleObject(child.hProcess, INFINITE) != WAIT_OBJECT_0 ||
        !GetExitCodeProcess(child.hProcess, &result)) {
        result = GetLastError();
    }
    CloseHandle(child.hProcess);
    ExitProcess(result);
}
