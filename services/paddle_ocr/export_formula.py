"""Developer-only export of the pinned Paddle inference model to an ONNX candidate."""
import argparse
from importlib.metadata import version
from pathlib import Path
import shutil
import subprocess

from apple_models import FORMULA_CONFIG, FORMULA_GRAPH, FORMULA_WEIGHTS, sha256


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    for name, expected in (
        ("inference.json", FORMULA_GRAPH),
        ("inference.pdiparams", FORMULA_WEIGHTS),
        ("inference.yml", FORMULA_CONFIG),
    ):
        if sha256(args.source / name) != expected:
            parser.error(f"Unexpected SHA-256 for {args.source / name}")
    if version("paddle2onnx") != "2.1.0" or version("paddlepaddle") != "3.3.1":
        parser.error("The validated exporter is paddle2onnx 2.1.0 with PaddlePaddle 3.3.1")
    args.destination.mkdir()
    subprocess.run([
        "paddle2onnx", "--model_dir", str(args.source),
        "--model_filename", "inference.json", "--params_filename", "inference.pdiparams",
        "--save_file", str(args.destination / "inference.onnx"), "--opset_version", "17",
    ], check=True)
    shutil.copyfile(args.source / "inference.yml", args.destination / "inference.yml")
    print("Candidate exported. Run verify_apple.py formula before using it in the service.")


if __name__ == "__main__":
    main()
