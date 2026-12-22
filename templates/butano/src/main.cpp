// WebGBA テンプレート（Butano, MIT）: Aボタンで背景色が変わる最小例。アセット不要。
#include "bn_core.h"
#include "bn_bg_palettes.h"
#include "bn_color.h"
#include "bn_keypad.h"

int main()
{
    bn::core::init();

    int red = 0;

    while(true)
    {
        if(bn::keypad::a_pressed())
        {
            red = (red + 4) % 32;
        }

        bn::bg_palettes::set_transparent_color(bn::color(red, 8, 16));
        bn::core::update();
    }
}
