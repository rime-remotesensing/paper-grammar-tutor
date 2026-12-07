#!/bin/sh
# Phase 4 — provisions the comparison environment INSIDE a throw-away container of the product
# stanza image (same Stanza / torch as production). Everything is written to the /data mount
# (a directory on the host's work drive): no model, cache or package lands in the image.
#
#   docker run --rm -v <data-dir>:/data -e TMPDIR=/data/tmp paper-grammar-tutor-stanza-syntax:latest \
#     sh /data/../setup-env.sh   (or mount this file; see README.md)
#
# <data-dir>/stanza_resources  : starts as a copy of the production image's /root/stanza_resources
# <data-dir>/pylib             : pip --target for transformers (Stanza's "transformers" extra)
# <data-dir>/hf-cache          : HF_HOME (google/electra-large-discriminator)
set -eu
export HF_HOME=/data/hf-cache PYTHONPATH=/data/pylib STANZA_RESOURCES_DIR=/data/stanza_resources
python -c "import stanza, torch; print('stanza', stanza.__version__, 'torch', torch.__version__)"
if ! python -c "import transformers" 2>/dev/null; then
  pip install --no-cache-dir --quiet --target /data/pylib "transformers${TRANSFORMERS_SPEC:-}"
fi
python -c "import transformers, tokenizers; print('transformers', transformers.__version__, 'tokenizers', tokenizers.__version__)"
python - <<'PY'
import stanza
# the resources.json of the installed Stanza version is used as is (already in the copied dir)
for processors in (
    {'tokenize': 'combined_charlm', 'lemma': 'combined_charlm', 'pos': 'combined_electra-large', 'depparse': 'combined_electra-large'},
    {'constituency': 'ptb3-revised_charlm'},
    {'constituency': 'ptb3-revised_electra-large'},
):
    stanza.download('en', model_dir='/data/stanza_resources', package=None, processors=processors,
                    download_json=False, verbose=False)
from transformers import AutoModel, AutoTokenizer
AutoTokenizer.from_pretrained('google/electra-large-discriminator')
AutoModel.from_pretrained('google/electra-large-discriminator')
print('models ready')
PY
