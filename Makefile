.DEFAULT_GOAL := test
FEDORA ?= 45
.PHONY: test rpm packages translations schemas
translations:
	mkdir -p locale/pt_BR/LC_MESSAGES
	msgfmt --check --check-format po/pt_BR.po -o locale/pt_BR/LC_MESSAGES/drivesync-gnome-shell.mo

schemas:
	glib-compile-schemas --strict schemas

test: translations schemas
	msgcmp po/pt_BR.po po/drivesync-gnome-shell.pot
	node --experimental-default-type=module tests/snapshot.mjs
	node --experimental-default-type=module tests/batch.mjs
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

ifeq ($(firstword $(MAKECMDGOALS)),publish-tag)
release_version := $(word 2,$(MAKECMDGOALS))
ifneq ($(words $(MAKECMDGOALS)),2)
$(error Usage: make publish-tag <version>)
endif
ifeq ($(filter 0% 1% 2% 3% 4% 5% 6% 7% 8% 9%,$(release_version)),)
$(error Expected a numeric SemVer such as 0.1.4-alpha)
endif
export DRIVESYNC_RELEASE_VERSION := $(release_version)
.PHONY: $(release_version)
$(release_version): ;
endif

.PHONY: publish-tag
publish-tag:
	@python3 scripts/release/prepare-release.py --publish "$$DRIVESYNC_RELEASE_VERSION"

.PHONY: publish-devel
publish-devel: translations schemas
	sh scripts/install-devel.sh
