"""Fetch pinned official OCR artifacts and verify the local formula build."""
import argparse
import hashlib
import json
import os
import shutil
from pathlib import Path
from tempfile import NamedTemporaryFile, TemporaryDirectory
from urllib.error import HTTPError
from urllib.request import urlopen

DET = "PP-OCRv6_medium_det"
REC = "PP-OCRv6_medium_rec"
FORMULA = "PP-FormulaNet_plus-M"
FORMULA_WEIGHTS = "f16ef9b5c8227da70d3ec969a5195f4d62c1154427b883f4d6cff07633654041"
FORMULA_ONNX = "a1156de374089ec2edddd0aecf5e4255df65ffe94eb126f4d5d81e95aa520c6f"
FORMULA_GRAPH = "8333a7f650766a748e273c550d278601dd19dfeee1c4b01038ff632f134d9884"
FORMULA_CONFIG = "87b5f3d7f2b2fe553627d77b37f496608ca150ebd0ef62d362591edca47b5538"
FORMULA_RELEASE = "formula-onnx-pp-formulanet-plus-m-v1"
FORMULA_RELEASE_MANIFEST = "9f8efdce05fd4760e929d2431d1e6777121d6d3fde60bbd5922b815eba044f33"
FORMULA_RELEASE_URL = (
    "https://github.com/rime-remotesensing/paper-grammar-tutor/releases/download/"
    + FORMULA_RELEASE
)
FORMULA_RELEASE_FILES = {
    "LICENSE.txt": "cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30",
    "NOTICE.txt": "cd560132604d3d8b883e7a497231658d876454cc165a0d721e351359f6300eef",
    "encoder.onnx": "179c146bcf95cbcbbdff46adea40bac8eaed7d54c10f86a6262fe3b408eb4f9d",
    "decoder.onnx": "c0268744154010f167d920815e9bf4ce240827888f004409e1e96d8788c15406",
    "interface.json": "374fa1cbf72b5284f58f2c6eae145cd4007fcd52343c3b2964a51b96f1df9fe4",
    "inference.yml": FORMULA_CONFIG,
}
OCR_ARTIFACTS = {
    DET: ("61323801669c338b7891481ec7bac61ce31b576a", {
        "inference.onnx": "eb13b44b25bb36f89528b68720af8a61d9cf381176107f465db1757b65d086e1",
        "inference.yml": "7298d5ead546584af2504d03355f881ac7a7bc0eb1e282d3e159277c1d0af871",
    }),
    REC: ("50c7eacafc52fa7bcf4194e8cd08e46f8558504b", {
        "inference.onnx": "9c09abf0957f7968c7586464b7397b84ad2387a0497a351af40e9acc71b673ba",
        "inference.yml": "991b700facf5b50a7de193468207d5f4255b538dde0d312ae3b7c7a9b6873129",
    }),
}


def sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as source:
        while chunk := source.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def fetch_ocr_models(root):
    for model, (revision, files) in OCR_ARTIFACTS.items():
        directory = root / model
        directory.mkdir(parents=True, exist_ok=True)
        for name, digest in files.items():
            target = directory / name
            if target.is_file() and sha256(target) == digest:
                continue
            url = f"https://huggingface.co/PaddlePaddle/{model}_onnx/resolve/{revision}/{name}"
            with NamedTemporaryFile(dir=directory, delete=False) as output:
                temporary = Path(output.name)
            try:
                with urlopen(url, timeout=120) as response, temporary.open("wb") as output:
                    while chunk := response.read(1024 * 1024):
                        output.write(chunk)
                if sha256(temporary) != digest:
                    raise ValueError(f"SHA-256 mismatch: {target}")
                temporary.replace(target)
            finally:
                temporary.unlink(missing_ok=True)


def formula_artifact_files(directory):
    if (directory / "interface.json").is_file():
        return ("encoder.onnx", "decoder.onnx", "interface.json")
    return ("inference.onnx",)


def verify_formula(directory):
    manifest_path = directory / "manifest.json"
    if not manifest_path.is_file():
        raise RuntimeError("No developer-built PP-FormulaNet_plus-M ONNX artifact; see docs/MACOS.md")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if (manifest.get("sourceWeightsSha256") != FORMULA_WEIGHTS or
        manifest.get("sourceGraphSha256") != FORMULA_GRAPH or
        not manifest.get("parityImages")):
        raise ValueError("Formula artifact has no matching source hashes or parity record")
    files = manifest.get("files", {})
    for name in formula_artifact_files(directory):
        if sha256(directory / name) != files.get(name):
            raise ValueError(f"SHA-256 mismatch: {directory / name}")
    if sha256(directory / "inference.yml") != FORMULA_CONFIG:
        raise ValueError("Unexpected formula configuration SHA-256")
    return directory


def install_formula(source, root):
    verify_formula(source)
    destination = root / FORMULA
    if source.resolve() == destination.resolve():
        return
    with TemporaryDirectory(dir=root, prefix="formula-") as scratch:
        candidate = Path(scratch) / "candidate"
        candidate.mkdir()
        for name in (*formula_artifact_files(source), "inference.yml", "manifest.json"):
            shutil.copyfile(source / name, candidate / name)
        for name in ("LICENSE.txt", "NOTICE.txt"):
            if (source / name).is_file():
                shutil.copyfile(source / name, candidate / name)
        verify_formula(candidate)
        backup = Path(scratch) / "previous"
        if destination.exists():
            destination.rename(backup)
        try:
            candidate.rename(destination)
        except OSError:
            if backup.exists():
                backup.rename(destination)
            raise


def fetch_formula_release(root, *, optional=False):
    destination = root / FORMULA
    pinned_files = {**FORMULA_RELEASE_FILES, "manifest.json": FORMULA_RELEASE_MANIFEST}
    if all((destination / name).is_file() and sha256(destination / name) == digest
           for name, digest in pinned_files.items()):
        return
    # Fetch the small manifest first so an unpublished release does not trigger large requests.
    with TemporaryDirectory(dir=root, prefix="formula-release-") as scratch:
        candidate = Path(scratch)
        try:
            with urlopen(f"{FORMULA_RELEASE_URL}/manifest.json", timeout=30) as response:
                (candidate / "manifest.json").write_bytes(response.read(65536))
        except HTTPError as exc:
            if exc.code != 404 or not optional:
                raise
            print(f"Formula release {FORMULA_RELEASE} is not available. See docs/MACOS.md.")
            return
        if sha256(candidate / "manifest.json") != FORMULA_RELEASE_MANIFEST:
            raise ValueError("SHA-256 mismatch: manifest.json")
        for name, digest in FORMULA_RELEASE_FILES.items():
            target = candidate / name
            with urlopen(f"{FORMULA_RELEASE_URL}/{name}", timeout=120) as response, target.open("wb") as output:
                shutil.copyfileobj(response, output, length=1024 * 1024)
            if sha256(target) != digest:
                raise ValueError(f"SHA-256 mismatch: {name}")
        install_formula(candidate, root)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--formula-artifact", type=Path)
    parser.add_argument("--fetch-formula", choices=["optional", "required"])
    args = parser.parse_args()
    root = Path(os.environ["PGT_APPLE_MODEL_DIR"])
    fetch_ocr_models(root)
    if args.formula_artifact is not None:
        install_formula(args.formula_artifact, root)
    elif args.fetch_formula:
        fetch_formula_release(root, optional=args.fetch_formula == "optional")
