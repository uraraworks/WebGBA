@ WebGBA 最小crt0（自作, MIT）。ヘッダ領域を確保し、スタック設定・.data転送・.bssクリア後に main を呼ぶ。
@ ヘッダのタイトル/チェックサムはビルド後にJS側で埋める。ロゴ領域は空（mGBAのHLE BIOSでは起動するが実機では起動しない）。
    .section .crt0, "ax"
    .global _start
    .arm
_start:
    b       start_vector
    .fill   188, 1, 0

start_vector:
    mov     r0, #0x12           @ IRQモード
    msr     cpsr_c, r0
    ldr     sp, =0x03007FA0
    mov     r0, #0x1F           @ Systemモード
    msr     cpsr_c, r0
    ldr     sp, =0x03007F00

    ldr     r0, =__data_lma     @ .data を ROM -> IWRAM へ
    ldr     r1, =__data_start
    ldr     r2, =__data_end
1:  cmp     r1, r2
    ldrlo   r3, [r0], #4
    strlo   r3, [r1], #4
    blo     1b

    ldr     r1, =__bss_start    @ .bss をゼロクリア
    ldr     r2, =__bss_end
    mov     r3, #0
2:  cmp     r1, r2
    strlo   r3, [r1], #4
    blo     2b

    ldr     r0, =main
    mov     lr, pc
    bx      r0
3:  b       3b
    .pool
