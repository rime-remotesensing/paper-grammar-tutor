"""Development tool for splitting the known FormulaNet M ONNX Loop at its original boundaries."""
import argparse
from copy import deepcopy
import json
from pathlib import Path
import shutil

from apple_models import FORMULA_ONNX, sha256


def free_inputs(graph):
    defined = {value.name for value in graph.input} | {value.name for value in graph.initializer}
    defined |= {name for node in graph.node for name in node.output}
    reads = {name for node in graph.node for name in node.input if name}
    for node in graph.node:
        for attribute in node.attribute:
            if attribute.HasField("g"):
                reads |= free_inputs(attribute.g)
    return reads - defined


def split(source, target):
    import onnx
    from onnx import helper

    path = source / "inference.onnx"
    if sha256(path) != FORMULA_ONNX:
        raise ValueError("Splitting requires the validated full ONNX export")
    model = onnx.load(path)
    graph = model.graph
    (loop,) = [node for node in graph.node if node.op_type == "Loop"]
    if graph.node[-1].name != loop.name or loop.input[0] or len(graph.output) != 1:
        raise ValueError("Unexpected FormulaNet loop interface")
    body = deepcopy(loop.attribute[0].g)
    constants = {node.output[0]: node for node in graph.node if node.op_type == "Constant"}
    captured = free_inputs(body)
    dynamic = sorted(captured - constants.keys())
    inferred = onnx.shape_inference.infer_shapes(model)
    types = {value.name: value for value in inferred.graph.value_info}
    encoder_outputs = []
    for name, formal in zip(loop.input[1:], body.input[1:], strict=True):
        value = deepcopy(formal)
        value.name = name
        encoder_outputs.append(value)
    for name in dynamic:
        encoder_outputs.append(types[name])
        body.input.append(types[name])
    del inferred, types
    for name in sorted(captured & constants.keys(), reverse=True):
        body.node.insert(0, constants[name])
    # The original Loop starts some cache inputs as scalars, later replacing them with tensors.
    # Loop's internal binding permits this. Standalone decoder input shapes must permit both.
    states = len(loop.input) - 2
    for value in body.input[2:2 + states]:
        value.type.tensor_type.ClearField("shape")

    needed = {value.name for value in encoder_outputs}
    encoder_nodes = []
    for node in reversed(graph.node[:-1]):
        if needed.intersection(node.output):
            encoder_nodes.append(node)
            needed.update(node.input)
    encoder = helper.make_graph(list(reversed(encoder_nodes)), "formula_encoder", graph.input, encoder_outputs)
    target.mkdir()
    for name, piece in (("encoder", encoder), ("decoder", body)):
        onnx.save(
            helper.make_model(piece, ir_version=model.ir_version, opset_imports=model.opset_import),
            target / f"{name}.onnx",
        )
    (target / "interface.json").write_text(json.dumps({
        "tokensIndex": list(loop.output).index(graph.output[0].name),
        "states": states,
    }, indent=2), encoding="utf-8")
    shutil.copyfile(source / "inference.yml", target / "inference.yml")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    split(args.source, args.destination)
