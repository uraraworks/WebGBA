# WebGBA テンプレート: Butano 用 Makefile（MIT）
# Butano 付属テンプレートと同じ変数構成。LIBBUTANO を Butano の butano/ ディレクトリに合わせてください。
# 必要: devkitARM（devkitPro）、Python 3、Butano（https://github.com/GValiente/butano）

TARGET      :=  $(notdir $(CURDIR))
BUILD       :=  build
LIBBUTANO   :=  ../../butano/butano
PYTHON      :=  python
SOURCES     :=  src
INCLUDES    :=  include
DATA        :=
GRAPHICS    :=  graphics
AUDIO       :=  audio
DMGAUDIO    :=  dmg_audio
ROMTITLE    :=  WEBGBA BN
ROMCODE     :=  ZWBJ
USERFLAGS   :=
USERCXXFLAGS:=
USERASFLAGS :=
USERLDFLAGS :=
USERLIBDIRS :=
USERLIBS    :=
DEFAULTLIBS :=
STACKTRACE  :=
USERBUILD   :=
EXTTOOL     :=

ifndef LIBBUTANOABS
	export LIBBUTANOABS	:=	$(realpath $(LIBBUTANO))
endif

include $(LIBBUTANOABS)/butano.mak
