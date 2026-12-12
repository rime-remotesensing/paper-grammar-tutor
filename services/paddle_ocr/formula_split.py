"""Run the exported PP-FormulaNet_plus-M encoder and one original decoder step."""
import json

import numpy as np


class SplitRunner:
    def __init__(self, directory, make_session):
        interface = json.loads((directory / "interface.json").read_text(encoding="utf-8"))
        self.token_index = interface["tokensIndex"]
        self.state_count = interface["states"]
        self.encoder = make_session("encoder", directory / "encoder.onnx")
        self.decoder = make_session("decoder", directory / "decoder.onnx")
        (image,) = self.encoder.get_inputs()
        self.image_name = image.name
        self.decoder_inputs = [value.name for value in self.decoder.get_inputs()]

    def __call__(self, x):
        image = x if isinstance(x, np.ndarray) else x[0]
        condition, *outputs = self.encoder.run(None, {self.image_name: image})
        carried, features = outputs[:self.state_count], outputs[self.state_count:]
        for index in range(2560):
            if not np.asarray(condition).item():
                break
            step = np.array([index], dtype=np.int64)
            feed = [step, np.asarray(condition).reshape(()), *carried, *features]
            condition, *carried = self.decoder.run(None, dict(zip(self.decoder_inputs, feed, strict=True)))
        else:
            if np.asarray(condition).item():
                raise RuntimeError("Formula decoder exceeded the original generation limit")
        return [carried[self.token_index]]
