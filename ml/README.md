# Offline badge cutout pipeline

This directory is the reproducible, offline-only pipeline for the production
badge cutout feature. It is not a backend dependency and is never imported by
the Django app. Raw photos, teacher masks, environments and training outputs
live under ignored directories here.

## Production input

Production access is read-only. `scripts/sync_prod.py` opens SQLite with
`mode=ro`, issues SELECT statements, streams existing files from the media
directory and writes only to this machine. It needs an SSH host that permits
read-only access; the default is the existing `root@192.168.3.150` setup. Do not
put credentials in a dataset, report or commit.

```powershell
uv venv ml/.venv --python 3.12
uv pip install --python ml/.venv/Scripts/python.exe -r ml/requirements.txt
$env:U2NET_HOME = (Resolve-Path ml/.data/models).Path
python ml/scripts/sync_prod.py
python ml/scripts/label_main.py
python ml/scripts/synthesize.py
```

The snapshot on 2026-12-15 contained 1,572 badge images reachable from 631
products: 631 main images and 941 supplementary images. Main images alone are
used for mask supervision because supplementary images are mostly multi-item
promotion artwork/collages. Supplementary photos supply blurred backgrounds
for training composites only. Production accessories and non-badge categories
are never treated as foreground targets.

**Masks are teacher-assisted weak labels, not a human-verified gold set.**
Circle/ellipse masks start from U²-Net and are replaced by a fitted ellipse
only when IoU with the teacher component is at least 0.985. Rectangle masks
come from an exterior flood fill because the salient-object teacher often
selects the printed character instead of the full rounded rectangle. Heart
masks are teacher masks. A contact-sheet audit was performed, but a complete
independent human annotation pass is still required before a general-accuracy
claim. No external teacher is used for browser inference.

Splits are by product group, never by image. Heart products are all held out
for review because there are only four. Supplementary images never enter the
same-group training split. `synthesize.py` reads only training labels; it
creates scale/rotation/perspective composites with exact masks and synthetic
heart silhouettes filled from real printed textures, so no real heart enters
training.

## Training and export

```powershell
$env:TORCH_HOME = (Resolve-Path ml/.data).Path + 'models	orch'
python ml/scripts/train_student.py --epochs 8 --batch-size 8 --input-size 384
python ml/scripts/export_model.py --checkpoint ml/runs/student_v1/epoch2.pt --version badge-cutout-v2 --input-size 768
```

The committed model is epoch 2 of a schedule that was stopped after its second
epoch once both validation loss and Dice had improved. The exported graph has
one RGB input named `input` and one sigmoid mask output named `probability`.
It was exported at 768×768 even though training used 384×384; the fully
convolutional head handled the larger input better. The 512 export was retained
only as an experiment (higher resolution improved boundary F). The parity
difference between PyTorch and ONNX Runtime is recorded in
`runs/export/badge-cutout-v2.report.json`.

Python in this managed environment may not be allowed to write directly under
`frontend/public`; if export reports “public staging skipped”, copy the exported
ONNX and manifest into `frontend/public/models/cutout/` explicitly. The model
file is about 13 MB. The pinned manifest in that directory determines which
file is used; old model versions are not bundled.


## Ellipse-focused v2 dataset and v3 fine-tune (2026-12-16)

`main_v1` stays unchanged. The ellipse refresh can be fetched without touching the old snapshot:

```powershell
python ml/scripts/sync_prod.py --shape ellipse --output ml/.data/prod-snapshot-ellipse-20261216
```

`build_ellipse_dataset.py` writes the ignored `labels/ellipse_v2` manifest: the original 41 ellipse mains plus seven visually reviewed single-object supplementary images whose groups belong to the training split. It consumes the ignored baseline proposals in `eval/ellipse_baseline/v2_extra_candidates/report.json`; those proposals are drafts, not independent gold labels. The current online inventory has the same 130 ellipse images as the earlier snapshot.

The actual TypeScript frame detector can be evaluated from cached ONNX probabilities. `prepare_frame_inputs.py` mirrors the worker's input resize, and `frame_runtime.mjs` bundles the current detector/postprocessor for Node:

```powershell
python ml/scripts/prepare_frame_inputs.py --onnx frontend/public/models/cutout/badge-cutout-v3.onnx --manifest frontend/public/models/cutout/manifest.json --out ml/.data/eval/my_check --case sample=path/to/photo.jpg
node ml/scripts/frame_runtime.mjs ml/.data/eval/my_check/index.json ml/.data/eval/my_check/report.json
```

The v3 checkpoint was fine-tuned from v2 (not from scratch) on the reviewed ellipse set with real circle/rectangle replay, bounded synthetic replay, geometry-consistent oval augmentation and 50 optimizer steps. Reproduce the candidate in an ignored run directory:

```powershell
python ml/scripts/finetune_ellipse.py --init-checkpoint ml/runs/student_v1/best.pt --run ml/runs/ellipse_v2 --epochs 1 --max-steps 50 --lr 3e-5 --synthetic-ellipse 160 --synthetic-other 160 --ellipse-repeat 5
```

Export to a staging directory first; `export_model.py` also accepts `--circle-edge-threshold` (default 0.075). A Python install may not be allowed to write under `frontend/public`, in which case copy the ONNX explicitly and update the pinned manifest with the printed SHA-256 and `circleEdgeThreshold`.

```powershell
python ml/scripts/export_model.py --checkpoint ml/runs/ellipse_v2/epoch1.pt --version badge-cutout-v3 --input-size 768 --frontend-public ml/.data/candidate_public/v3
```

Runtime arbitration and the new regression fixture are documented in `QUALITY_REPORT.md`. The user-supplied oval photo is an acceptance case, not an independent population benchmark; keep it out of training and state that limitation with any reported result.

The pinned model is now `badge-cutout-v3` (SHA-256 `50f37defeecfbb9543576b294df22d195682b00b92c04b94cf600aaeb240fba0`); v2 is retained in the same directory for rollback and for reproducing the baseline. The 48-sample ellipse set remains a teacher-assisted, manually reviewed draft rather than an independent gold benchmark.

## Locked-test runtime evaluation

Note: since 2026-12-16 the browser feature returns a crop-frame suggestion via
`frameDetection.ts` (model geometry plus edge-circle rescue), not an RGBA file.
The alpha evaluator below is kept as evidence for the segmentation model and
is not the live UI contract.

```powershell
python ml/scripts/prepare_eval.py --onnx ml/runs/export/badge-cutout-v2.onnx --input-size 768
node ml/scripts/evaluate_runtime.mjs
```

The evaluator bundles the actual TypeScript postprocessor with esbuild and runs
it on locked test images. Results are written to
`ml/.data/eval/runtime_report.json` and summarized in [QUALITY_REPORT.md](QUALITY_REPORT.md).
The evaluator measures a candidate model; it never edits the manifest.
