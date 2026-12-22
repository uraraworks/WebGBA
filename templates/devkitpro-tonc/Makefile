# WebGBA テンプレート: devkitPro (devkitARM + libtonc) 用の最小 Makefile（MIT）
# 使い方: make        → $(TARGET).gba を生成
#         make clean
# 必要: devkitPro の gba-dev（devkitARM, libtonc, gbafix）。DEVKITPRO / DEVKITARM 環境変数が設定されていること。

ifeq ($(strip $(DEVKITARM)),)
$(error DEVKITARM が未設定です。devkitPro (gba-dev) をインストールしてください: https://devkitpro.org/wiki/Getting_Started)
endif

TARGET   := mygame
TITLE    := MYGAME
GAMECODE := ZMYJ

SOURCES  := $(wildcard source/*.c)
OBJS     := $(patsubst source/%.c,build/%.o,$(SOURCES))

PREFIX   := $(DEVKITARM)/bin/arm-none-eabi-
CC       := $(PREFIX)gcc
OBJCOPY  := $(PREFIX)objcopy
GBAFIX   := $(DEVKITPRO)/tools/bin/gbafix
LIBTONC  := $(DEVKITPRO)/libtonc

ARCH     := -mthumb -mthumb-interwork
CFLAGS   := -g -Wall -O2 -mcpu=arm7tdmi -mtune=arm7tdmi $(ARCH) -I$(LIBTONC)/include -Iinclude
LDFLAGS  := -g $(ARCH) -specs=gba.specs
LIBS     := -L$(LIBTONC)/lib -ltonc

.PHONY: all clean

all: $(TARGET).gba

$(TARGET).gba: $(TARGET).elf
	$(OBJCOPY) -O binary $< $@
	$(GBAFIX) $@ -t$(TITLE) -c$(GAMECODE)

$(TARGET).elf: $(OBJS)
	$(CC) $(LDFLAGS) $(OBJS) $(LIBS) -o $@

build/%.o: source/%.c
	@mkdir -p build
	$(CC) $(CFLAGS) -c $< -o $@

clean:
	rm -rf build $(TARGET).elf $(TARGET).gba
