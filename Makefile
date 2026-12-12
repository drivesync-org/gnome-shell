FEDORA ?= 45
.PHONY: test rpm packages
test:
	node --experimental-default-type=module tests/presentation.mjs
	GIO_USE_VFS=local dbus-run-session -- gjs -m tests/dbus.js
	python3 -m unittest discover -s tests -p 'test_release.py'
rpm:
	bash scripts/build.sh fedora $(FEDORA)
packages:
	bash scripts/build.sh fedora 44
	bash scripts/build.sh fedora 45
	bash scripts/build.sh fedora rawhide

.PHONY: live-test
live-test:
	gjs -m tests/live.js
