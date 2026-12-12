%global uuid drivesync@drivesync-org.github.io
Name: gnome-shell-extension-drivesync
Version: 0.1.0~alpha.1
Release: 1%{?dist}
Summary: DriveSync synchronization status in GNOME Quick Settings
License: GPL-3.0-or-later
URL: https://github.com/drivesync-org/gnome-shell
Source0: %{name}-%{version}.tar.gz
BuildArch: noarch
BuildRequires: nodejs
BuildRequires: python3
BuildRequires: gjs
BuildRequires: dbus-daemon
Requires: gnome-shell >= 50
Requires: gnome-shell < 52

%description
Optional read-only status indicator for the production DriveSync Flatpak.
DriveSync is not required to install or load the extension.

%prep
%autosetup

%build
# JavaScript sources are installed without transpilation.

%check
node --experimental-default-type=module tests/presentation.mjs
GIO_USE_VFS=local dbus-run-session -- gjs -m tests/dbus.js
python3 -m unittest discover -s tests -p 'test_release.py'

%install
mkdir -p %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}
cp -r extension.js metadata.json stylesheet.css provider icons %{buildroot}%{_datadir}/gnome-shell/extensions/%{uuid}/

%files
%license LICENSE
%doc README.md CONTRIBUTING.md
%{_datadir}/gnome-shell/extensions/%{uuid}/
