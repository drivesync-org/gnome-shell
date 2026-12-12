.DEFAULT_GOAL := test
FEDORA ?= 45
.PHONY: test rpm packages translations
translations:
	mkdir -p locale/pt_BR/LC_MESSAGES
	msgfmt --check --check-format po/pt_BR.po -o locale/pt_BR/LC_MESSAGES/drivesync-gnome-shell.mo

test: translations
	msgcmp po/pt_BR.po po/drivesync-gnome-shell.pot
	node --experimental-default-type=module tests/presentation.mjs
	GIO_USE_VFS=local dbus-run-session -- gjs -m tests/dbus.js
	LANGUAGE=pt_BR LC_ALL=en_US.UTF-8 gjs -m tests/translations.js
	LANGUAGE=en_US LC_ALL=en_US.UTF-8 gjs -m tests/translations.js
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
