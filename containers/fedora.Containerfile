ARG FEDORA=45
FROM registry.fedoraproject.org/fedora:${FEDORA}
RUN dnf install -y glibc-langpack-en gettext glib2 dbus-daemon python3 git rpm-build nodejs gjs make tar gzip findutils && dnf clean all
WORKDIR /src
