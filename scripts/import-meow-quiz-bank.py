"""Export exact text matches from the Meow Quiz workbook to the runtime bank."""
import json
from pathlib import Path
import re
import sys
from xml.etree import ElementTree
from zipfile import ZipFile

QUESTION_ALIASES = {
    "阿茨依手臂上写着什么字": "阿茨伊手臂上的字是",
    "阿茨伊手臂上写着什么字": "阿茨伊手臂上的字是",
}


def normalize(value):
    halfwidth = "".join(chr(ord(char) - 0xFEE0) if "！" <= char <= "～" else char for char in value)
    return re.sub(r"[\s?!.。、“”‘’「」『』【】,;:，；：《》〈〉·、]", "", halfwidth.lower())


def read_bank(filename):
    with ZipFile(filename) as workbook:
        strings = ElementTree.fromstring(workbook.read("xl/sharedStrings.xml"))
        shared = ["".join(node.text or "" for node in entry.findall(".//{*}t")) for entry in strings]
        sheet = ElementTree.fromstring(workbook.read("xl/worksheets/sheet1.xml"))

    bank = {}
    for row in sheet.findall(".//{*}row")[1:]:
        cells = {}
        for cell in row.findall("{*}c"):
            column = re.match(r"[A-Z]+", cell.get("r")).group()
            value = cell.findtext("{*}v", "")
            cells[column] = shared[int(value)] if cell.get("t") == "s" else value
        question = cells.get("A", "")
        answer = cells.get("B", "")
        if question in ("【带图题】", "【看图猜人物/技能/地图】") or not question or not answer:
            continue
        bank.setdefault(normalize(question), set()).add(normalize(answer))
    for alias, original in QUESTION_ALIASES.items():
        answers = bank.get(normalize(original))
        if answers:
            bank.setdefault(normalize(alias), set()).update(answers)
    return {question: sorted(answers) for question, answers in bank.items()}


if __name__ == "__main__":
    output = Path(__file__).resolve().parents[1] / "src/shared/meow-quiz-bank.json"
    bank = read_bank(sys.argv[1])
    output.write_text(json.dumps(bank, ensure_ascii=False, indent=2) + "\n", encoding="utf8")
