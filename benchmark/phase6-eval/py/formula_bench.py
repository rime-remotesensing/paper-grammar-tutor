"""Phase 6.2 model selection: recognise every crop of set.json with each formula model; time and
GPU memory per model."""
import json, sys, time, os
import paddle
from paddlex import create_model
models = sys.argv[1].split(",")
items = json.load(open("/eval/set.json"))
out = {}
for name in models:
    paddle.device.cuda.empty_cache()
    t0 = time.time()
    model = create_model(model_name=name)
    load_s = time.time() - t0
    # warm-up
    list(model.predict(f"/crops/{items[0]['file']}", batch_size=1))
    paddle.device.cuda.reset_max_memory_allocated()
    res, times = [], []
    for it in items:
        t = time.time()
        r = list(model.predict(f"/crops/{it['file']}", batch_size=1))[0]
        times.append(time.time() - t)
        res.append({"file": it["file"], "latex": r["rec_formula"]})
    mem = paddle.device.cuda.max_memory_allocated() / 2**20
    times.sort()
    out[name] = {"load_s": round(load_s, 1), "median_s": round(times[len(times)//2], 3), "p90_s": round(times[int(len(times)*0.9)], 3), "max_s": round(times[-1], 3), "gpu_mem_mb": round(mem), "results": res}
    print(name, {k: v for k, v in out[name].items() if k != "results"}, flush=True)
    del model
json.dump(out, open(f"/eval/bench-{'_'.join(models)}.json", "w"), ensure_ascii=False, indent=1)
