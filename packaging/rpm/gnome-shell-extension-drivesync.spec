%global uuid drivesync@drivesync-org.github.io
Name: gnome-shell-extension-drivesync
Epoch: 1
Version: 0.1.3
Release: 1%{?dist}
Summary: DriveSync synchronization status in GNOME Quick Settings
License: GPL-3.0-or-later
URL: https://github.com/drivesync-org/gnome-shell
Source0: %{name}-%{version}.tar.gz
BuildArch: noarch
BuildRequires: (glibc-langpack-en or glibc-all-langpacks)
BuildRequires: gettext
BuildRequires: glib2
BuildRequires: make
BuildRequires: git-core
BuildRequires: nodejs
BuildRequires: python3
BuildRequires: gjs
BuildRequires: dbus-daemon
Requires: gnome-shell >= 50
Requires: gnome-shell < 52

%description
Optional synchronization status, download progress and deletion questions for
the production DriveSync Flatpak.
DriveSync is not required to install or load the extension.

%prep
%autosetup

%build
make translations schemas

%check
msgcmp po/pt_BR.po po/drivesync-gnome-shell.pot
node --experimental-default-type=module tests/snapshot.mjs
node --experimental-default-type=module tests/batch.mjs
GIO_USE_VFS=local dbus-run-session -- gjs -m tests/dbus.js
LANGUAGE=pt_BR LC_ALL=en_US.UTF-8 gjs -m tests/translations.js
LANGUAGE=en_US LC_ALL=en_US.UTF-8 gjs -m tests/translations.js
python3 -m unittest discover -s tests -p 'test_release.py'

%install
mkdir -p %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}
cp -r extension.js prefs.js metadata.json stylesheet.css provider downloads locale icons schemas %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/

%files
%license LICENSE
%doc README.md CONTRIBUTING.md
%{_datadir}/gnome-shell/extensions/%{uuid}/
