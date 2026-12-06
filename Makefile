# Skyline Scout tasks. On Windows without make, run the commands on the right directly.
PY ?= .venv/bin/python

.PHONY: setup test lint check-data smoke hooks

setup:
	python3 -m venv .venv
	$(PY) -m pip install -e ".[dev]"
	$(PY) scripts/install_hooks.py

test:
	$(PY) -m pytest -q

lint:
	$(PY) -m ruff check pipeline scripts tests

check-data:
	$(PY) scripts/check_no_data.py --history

smoke:
	$(PY) -m pipeline.cli smoke

hooks:
	$(PY) scripts/install_hooks.py
