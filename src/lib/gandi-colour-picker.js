/**
 * SKYEditor 颜色选择器（Gandi3 风格）。
 *
 * 在 SKY scratch-blocks 编译产物上重做 FieldColourSlider 的弹出面板：
 * 预览 + 十六进制输入 + 吸管；HSV 三条滑杆（读数统一 0-100）；18 个固定预设；
 * 最多 9 个最近使用的颜色（localStorage 全局共享，关闭面板时才记录）。
 *
 * 约定：
 * - 写回字段的始终是规范的 `#RRGGBB` 大写字符串，保持工程文件格式不变；
 * - 输入框边打边生效，不合法只标红、不改字段值；
 * - 面板选中颜色后不自动关闭，点工作区空白处或在输入框里按 Esc 才收起；
 * - 不依赖 goog.ui.Slider / goog.color，滑杆与颜色换算在模块内自行实现。
 */

const PRESETS = [
    '#FF4D4D', '#FF8C33', '#FFD500', '#A5E82D', '#3FC63F',
    '#16C79A', '#2BC9D6', '#3FA9FF', '#3B5BFF',
    '#9B5BFF', '#E05BE0', '#FF5C99', '#8C6239',
    '#FFFFFF', '#B9BFC9', '#7A8396', '#4A5163', '#000000'
];

const RECENT_LIMIT = 9;
const RECENT_KEY = 'skyeditor.blocks.recentColours';
const THUMB_SIZE = 18;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const parseHex = text => {
    if (typeof text !== 'string') {
        return null;
    }
    // 容忍首尾空白、末尾分号、被引号包住的粘贴内容。
    let s = text.replace(/^\s+|\s+$/g, '').replace(/^["']|["';]+$/g, '');
    s = s.replace(/^#/, '');
    if (/^[0-9a-fA-F]{3}$/.test(s)) {
        s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    }
    if (!/^[0-9a-fA-F]{6}$/.test(s)) {
        return null;
    }
    return '#' + s.toUpperCase();
};

const hsvToHex = (h, s, v) => {
    const hue = (((h % 360) + 360) % 360);
    const saturation = clamp(s, 0, 1);
    const value = clamp(v, 0, 255) / 255;
    const chroma = value * saturation;
    const hp = hue / 60;
    const x = chroma * (1 - Math.abs((hp % 2) - 1));
    let r1 = 0;
    let g1 = 0;
    let b1 = 0;
    if (hp < 1) {
        r1 = chroma;
        g1 = x;
    } else if (hp < 2) {
        r1 = x;
        g1 = chroma;
    } else if (hp < 3) {
        g1 = chroma;
        b1 = x;
    } else if (hp < 4) {
        g1 = x;
        b1 = chroma;
    } else if (hp < 5) {
        r1 = x;
        b1 = chroma;
    } else {
        r1 = chroma;
        b1 = x;
    }
    const m = value - chroma;
    const part = channel => Math.round(clamp(channel + m, 0, 1) * 255)
        .toString(16)
        .padStart(2, '0');
    return ('#' + part(r1) + part(g1) + part(b1)).toUpperCase();
};

const hexToHsv = colour => {
    const hex = parseHex(colour) || '#000000';
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const delta = max - min;
    let hue = 0;
    if (delta !== 0) {
        if (max === r) {
            hue = 60 * (((g - b) / delta) % 6);
        } else if (max === g) {
            hue = 60 * (((b - r) / delta) + 2);
        } else {
            hue = 60 * (((r - g) / delta) + 4);
        }
        if (hue < 0) {
            hue += 360;
        }
    }
    const saturation = max === 0 ? 0 : delta / max;
    return [hue, saturation, max * 255];
};

export default function installGandiColourPicker (ScratchBlocks) {
    const Field = ScratchBlocks.FieldColourSlider;
    if (!Field || !Field.prototype) {
        return;
    }
    if (Field._skyGandiColourPickerInstalled_) {
        return;
    }
    Field._skyGandiColourPickerInstalled_ = true;

    const proto = Field.prototype;
    const originalDispose = proto.dispose;

    const isZh = () => /[\u4e00-\u9fff]/.test(String(ScratchBlocks.Msg.COLOUR_HUE_LABEL || ''));

    Field.PRESETS = PRESETS.slice();
    Field.RECENT_LIMIT = RECENT_LIMIT;
    Field.RECENT_KEY_ = RECENT_KEY;
    Field.recent_ = [];
    Field.recentLoaded_ = false;
    Field.parseHex_ = parseHex;

    Field.isPreset_ = colour => Field.PRESETS.indexOf(colour) >= 0;

    Field.loadRecent_ = () => {
        if (Field.recentLoaded_) {
            return;
        }
        Field.recentLoaded_ = true;
        try {
            const raw = window.localStorage.getItem(Field.RECENT_KEY_);
            const list = raw ? JSON.parse(raw) : null;
            if (Array.isArray(list)) {
                for (let i = 0; i < list.length; i++) {
                    const hex = parseHex(list[i]);
                    if (hex && !Field.isPreset_(hex) && Field.recent_.indexOf(hex) === -1) {
                        Field.recent_.push(hex);
                    }
                    if (Field.recent_.length >= Field.RECENT_LIMIT) {
                        break;
                    }
                }
            }
        } catch (e) {
            // 隐私模式或存储被策略禁用时，只是没有“最近使用”，不影响面板打开。
        }
    };

    Field.rememberRecent_ = colour => {
        const hex = parseHex(colour);
        if (!hex || Field.isPreset_(hex)) {
            return;
        }
        Field.loadRecent_();
        const list = Field.recent_;
        for (let i = list.length - 1; i >= 0; i--) {
            if (list[i] === hex) {
                list.splice(i, 1);
            }
        }
        list.unshift(hex);
        list.length = Math.min(list.length, Field.RECENT_LIMIT);
        try {
            window.localStorage.setItem(Field.RECENT_KEY_, JSON.stringify(list));
        } catch (e) {
            // 存不下也不影响本次会话。
        }
    };

    proto.setColourFromHex_ = function (colour) {
        const hex = parseHex(colour);
        if (!hex) {
            return;
        }
        const hsv = hexToHsv(hex);
        this.hue_ = hsv[0];
        this.saturation_ = hsv[1];
        this.brightness_ = hsv[2];
        this.applyColour_(hex);
    };

    proto.applyColour_ = function (colour) {
        let value = colour;
        if (this.sourceBlock_) {
            value = this.callValidator(value);
        }
        if (value !== null && value !== undefined) {
            this.setValue(value);
        }
    };

    proto.createColourStops_ = function (channel) {
        const stops = [];
        for (let n = 0; n <= 360; n += 20) {
            switch (channel) {
            case 'hue':
                stops.push(hsvToHex(n, this.saturation_, this.brightness_));
                break;
            case 'saturation':
                stops.push(hsvToHex(this.hue_, n / 360, this.brightness_));
                break;
            case 'brightness':
                stops.push(hsvToHex(this.hue_, this.saturation_, 255 * n / 360));
                break;
            default:
                throw new Error('Unknown channel for colour sliders: ' + channel);
            }
        }
        return stops;
    };

    proto.setGradient_ = function (node, channel) {
        if (!node) {
            return;
        }
        const gradient = this.createColourStops_(channel).join(',');
        node.style.background = 'linear-gradient(to right, ' + gradient + ')';
    };

    proto.updateDom_ = function () {
        if (!this.hueTrack_) {
            return;
        }
        this.setGradient_(this.hueTrack_, 'hue');
        this.setGradient_(this.saturationTrack_, 'saturation');
        this.setGradient_(this.brightnessTrack_, 'brightness');

        this.hueReadout_.textContent = Math.floor(100 * this.hue_ / 360).toFixed(0);
        this.saturationReadout_.textContent = Math.floor(100 * this.saturation_).toFixed(0);
        this.brightnessReadout_.textContent = Math.floor(100 * this.brightness_ / 255).toFixed(0);

        if (this.hueTrack_) {
            this.hueTrack_.setAttribute('aria-valuenow', String(Math.round(this.hue_)));
        }
        if (this.saturationTrack_) {
            this.saturationTrack_.setAttribute('aria-valuenow', String(Math.round(this.saturation_ * 100) / 100));
        }
        if (this.brightnessTrack_) {
            this.brightnessTrack_.setAttribute('aria-valuenow', String(Math.round(this.brightness_)));
        }

        const colour = String(this.getValue()).toUpperCase();
        if (this.preview_) {
            this.preview_.style.background = colour;
        }
        if (this.hexInput_) {
            this.hexInput_.classList.remove('scratchColourPickerHexBad');
            // 正在输入且输入框里的写法已经指向同一个颜色时不能回写，否则三位简写
            // 会在打到一半时被展开、光标被顶到末尾；但点击色板/拖滑杆改了颜色后
            // 必须把输入框同步到新颜色，不能留着旧字。
            const typed = parseHex(this.hexInput_.value);
            const isTypingSameColour = document.activeElement === this.hexInput_ && typed === colour;
            if (!isTypingSameColour) {
                this.hexInput_.value = colour;
            }
        }
        this.updateSwatchSelection_();
    };

    proto.updateSwatchSelection_ = function () {
        if (!this.swatches_) {
            return;
        }
        const current = String(this.getValue()).toUpperCase();
        for (let i = 0; i < this.swatches_.length; i++) {
            const swatch = this.swatches_[i];
            swatch.classList.toggle(
                'scratchColourPickerSwatchOn',
                swatch.getAttribute('data-colour') === current
            );
        }
    };

    proto.updateSliderHandles_ = function () {
        if (!this.hueTrack_) {
            return;
        }
        const setThumb = (track, thumb, ratio) => {
            if (!track || !thumb) {
                return;
            }
            const width = track.clientWidth || 210;
            const max = Math.max(0, width - THUMB_SIZE);
            thumb.style.left = Math.round(clamp(ratio, 0, 1) * max) + 'px';
        };
        setThumb(this.hueTrack_, this.hueThumb_, this.hue_ / 360);
        setThumb(this.saturationTrack_, this.saturationThumb_, this.saturation_);
        setThumb(this.brightnessTrack_, this.brightnessThumb_, this.brightness_ / 255);
    };

    proto.cleanupColourPicker_ = function () {
        if (this.colourPickerDragCleanup_) {
            try {
                this.colourPickerDragCleanup_();
            } catch (e) {
                // ignore
            }
            this.colourPickerDragCleanup_ = null;
        }
        if (this.colourPickerBindings_) {
            for (let i = 0; i < this.colourPickerBindings_.length; i++) {
                try {
                    ScratchBlocks.unbindEvent_(this.colourPickerBindings_[i]);
                } catch (e) {
                    // ignore
                }
            }
            this.colourPickerBindings_ = null;
        }
        if (this.colourPickerNativeListeners_) {
            for (let i = 0; i < this.colourPickerNativeListeners_.length; i++) {
                const entry = this.colourPickerNativeListeners_[i];
                try {
                    entry[0].removeEventListener(entry[1], entry[2], false);
                } catch (e) {
                    // ignore
                }
            }
            this.colourPickerNativeListeners_ = null;
        }
        this.hueTrack_ = null;
        this.saturationTrack_ = null;
        this.brightnessTrack_ = null;
        this.hueThumb_ = null;
        this.saturationThumb_ = null;
        this.brightnessThumb_ = null;
        this.hueReadout_ = null;
        this.saturationReadout_ = null;
        this.brightnessReadout_ = null;
        this.hexInput_ = null;
        this.preview_ = null;
        this.swatches_ = null;
    };

    proto.createHeaderDom_ = function (parent) {
        const row = document.createElement('div');
        row.setAttribute('class', 'scratchColourPickerHeader');

        this.preview_ = document.createElement('div');
        this.preview_.setAttribute('class', 'scratchColourPickerPreview');
        row.appendChild(this.preview_);

        const input = document.createElement('input');
        input.setAttribute('class', 'scratchColourPickerHex');
        input.setAttribute('type', 'text');
        input.setAttribute('spellcheck', 'false');
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('maxlength', '7');
        input.setAttribute('placeholder', '#RRGGBB');
        input.setAttribute('aria-label', '#RRGGBB');
        this.hexInput_ = input;
        row.appendChild(input);

        this.colourPickerBindings_.push(ScratchBlocks.bindEventWithChecks_(input, 'input', this, () => {
            const hex = parseHex(input.value);
            if (hex) {
                this.setColourFromHex_(hex);
            } else {
                input.classList.add('scratchColourPickerHexBad');
            }
        }));

        this.colourPickerBindings_.push(ScratchBlocks.bindEventWithChecks_(input, 'blur', this, () => {
            input.classList.remove('scratchColourPickerHexBad');
            input.value = String(this.getValue()).toUpperCase();
        }));

        this.colourPickerBindings_.push(ScratchBlocks.bindEventWithChecks_(input, 'keydown', this, e => {
            if (e.key === 'Enter') {
                input.blur();
            } else if (e.key === 'Escape' || e.key === 'Esc') {
                input.value = String(this.getValue()).toUpperCase();
                input.blur();
                ScratchBlocks.DropDownDiv.hide();
                e.preventDefault();
            }
            // 别让输入框里的按键冒到工作区：Delete 在那边会删掉选中的积木。
            e.stopPropagation();
        }));

        if (Field.activateEyedropper_) {
            const button = document.createElement('button');
            button.setAttribute('class', 'scratchEyedropper');
            button.setAttribute('type', 'button');
            const tooltip = isZh() ? '从舞台取色' : 'Pick a color from the stage';
            button.setAttribute('title', tooltip);
            button.setAttribute('aria-label', tooltip);
            button.innerHTML = '<svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">' +
                '<path d="M10.6 2.2a2 2 0 0 1 2.9 2.9l-1.2 1.2 1 1-1.4 1.4-1-1L5.4 13.2H2.8v-2.6' +
                'l5.5-5.5-1-1L8.7 2.7l1 1 .9-.9Z" fill="none" stroke="currentColor" ' +
                'stroke-width="1.3" stroke-linejoin="round"></path></svg>';
            row.appendChild(button);
            this.colourPickerBindings_.push(ScratchBlocks.bindEventWithChecks_(
                button,
                'click',
                this,
                this.activateEyedropperInternal_
            ));
        }

        parent.appendChild(row);
    };

    proto.createSliderRow_ = function (parent, labelText, channel, maxValue, unitStep) {
        const labelContainer = document.createElement('div');
        labelContainer.setAttribute('class', 'scratchColourPickerLabel');
        const label = document.createElement('span');
        label.setAttribute('class', 'scratchColourPickerLabelText');
        label.textContent = labelText;
        const readout = document.createElement('span');
        readout.setAttribute('class', 'scratchColourPickerReadout');
        labelContainer.appendChild(label);
        labelContainer.appendChild(readout);
        parent.appendChild(labelContainer);

        const track = document.createElement('div');
        track.setAttribute('class', 'scratchColourPickerSlider');
        track.setAttribute('role', 'slider');
        track.setAttribute('tabindex', '0');
        track.setAttribute('aria-label', labelText);
        track.setAttribute('aria-valuemin', '0');
        track.setAttribute('aria-valuemax', String(maxValue));
        const thumb = document.createElement('div');
        thumb.setAttribute('class', 'scratchColourPickerThumb');
        track.appendChild(thumb);
        parent.appendChild(track);

        if (channel === 'hue') {
            this.hueTrack_ = track;
            this.hueThumb_ = thumb;
            this.hueReadout_ = readout;
        } else if (channel === 'saturation') {
            this.saturationTrack_ = track;
            this.saturationThumb_ = thumb;
            this.saturationReadout_ = readout;
        } else {
            this.brightnessTrack_ = track;
            this.brightnessThumb_ = thumb;
            this.brightnessReadout_ = readout;
        }

        const setChannelValue = value => {
            const clamped = clamp(value, 0, maxValue);
            if (channel === 'hue') {
                this.hue_ = clamped;
            } else if (channel === 'saturation') {
                this.saturation_ = clamped;
            } else {
                this.brightness_ = clamped;
            }
            this.applyColour_(hsvToHex(this.hue_, this.saturation_, this.brightness_));
        };

        const valueFromEvent = e => {
            const rect = track.getBoundingClientRect();
            if (!rect.width) {
                return 0;
            }
            const ratio = (e.clientX - rect.left - (THUMB_SIZE / 2)) / Math.max(1, rect.width - THUMB_SIZE);
            return clamp(ratio, 0, 1) * maxValue;
        };

        const onPointerDown = e => {
            if (typeof e.button === 'number' && e.button !== 0) {
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            setChannelValue(valueFromEvent(e));

            const finish = () => {
                window.removeEventListener('pointermove', onPointerMove, true);
                window.removeEventListener('pointerup', onPointerUp, true);
                window.removeEventListener('pointercancel', onPointerUp, true);
                window.removeEventListener('mousemove', onMouseMove, true);
                window.removeEventListener('mouseup', onMouseUp, true);
                if (this.colourPickerDragCleanup_ === finish) {
                    this.colourPickerDragCleanup_ = null;
                }
            };
            const onPointerMove = ev => {
                ev.preventDefault();
                ev.stopPropagation();
                setChannelValue(valueFromEvent(ev));
            };
            const onPointerUp = ev => {
                ev.preventDefault();
                ev.stopPropagation();
                finish();
            };
            // 兼容只派发 MouseEvent 的环境（记录器 / 自动化脚本）。
            const onMouseMove = ev => {
                ev.preventDefault();
                ev.stopPropagation();
                setChannelValue(valueFromEvent(ev));
            };
            const onMouseUp = ev => {
                ev.preventDefault();
                ev.stopPropagation();
                finish();
            };

            window.addEventListener('pointermove', onPointerMove, true);
            window.addEventListener('pointerup', onPointerUp, true);
            window.addEventListener('pointercancel', onPointerUp, true);
            window.addEventListener('mousemove', onMouseMove, true);
            window.addEventListener('mouseup', onMouseUp, true);
            if (this.colourPickerDragCleanup_) {
                this.colourPickerDragCleanup_();
            }
            this.colourPickerDragCleanup_ = finish;
        };

        track.addEventListener('pointerdown', onPointerDown, false);
        this.colourPickerNativeListeners_.push([track, 'pointerdown', onPointerDown]);

        // 也监听 mousedown：如果环境不产生 PointerEvent，仍可用鼠标拖动。
        const onMouseDownFallback = e => {
            if (typeof window.PointerEvent !== 'undefined') {
                return;
            }
            onPointerDown(e);
        };
        track.addEventListener('mousedown', onMouseDownFallback, false);
        this.colourPickerNativeListeners_.push([track, 'mousedown', onMouseDownFallback]);

        const onKeyDown = e => {
            let delta = 0;
            let nextValue = null;
            const current = channel === 'hue' ? this.hue_ :
                (channel === 'saturation' ? this.saturation_ : this.brightness_);
            switch (e.key) {
            case 'ArrowLeft':
            case 'ArrowDown':
                delta = -1;
                break;
            case 'ArrowRight':
            case 'ArrowUp':
                delta = 1;
                break;
            case 'Home':
                nextValue = 0;
                break;
            case 'End':
                nextValue = maxValue;
                break;
            default:
                return;
            }
            e.preventDefault();
            e.stopPropagation();
            if (nextValue === null) {
                nextValue = current + delta * unitStep;
            }
            setChannelValue(nextValue);
        };
        track.addEventListener('keydown', onKeyDown, false);
        this.colourPickerNativeListeners_.push([track, 'keydown', onKeyDown]);

        return readout;
    };

    proto.createSwatchRow_ = function (parent, colours, extraClass) {
        const row = document.createElement('div');
        row.setAttribute('class', 'scratchColourPickerSwatches ' + extraClass);
        for (let i = 0; i < colours.length; i++) {
            const hex = parseHex(colours[i]);
            if (!hex) {
                continue;
            }
            const swatch = document.createElement('button');
            swatch.setAttribute('class', 'scratchColourPickerSwatch');
            swatch.setAttribute('type', 'button');
            swatch.setAttribute('title', hex);
            swatch.setAttribute('data-colour', hex);
            swatch.setAttribute('aria-label', hex);
            swatch.style.background = hex;
            row.appendChild(swatch);
            this.swatches_.push(swatch);
            this.colourPickerBindings_.push(ScratchBlocks.bindEventWithChecks_(
                swatch,
                'mousedown',
                this,
                (function (colour) {
                    return function (e) {
                        this.setColourFromHex_(colour);
                        // 别让焦点落到按钮上，也别让这一下被当成工作区拖拽起手。
                        e.preventDefault();
                        e.stopPropagation();
                    };
                })(hex)
            ));
        }
        parent.appendChild(row);
    };

    proto.activateEyedropperInternal_ = function () {
        if (!Field.activateEyedropper_) {
            return;
        }
        Field.activateEyedropper_(value => {
            const hex = parseHex(value);
            if (!hex) {
                // 取消取色（Esc / 点击舞台外）时保留当前颜色。
                return;
            }
            this.setColourFromHex_(hex);
        });
    };

    proto.showEditor_ = function () {
        if (ScratchBlocks.locked) {
            return;
        }
        this.cleanupColourPicker_();
        ScratchBlocks.DropDownDiv.hideWithoutAnimation();
        ScratchBlocks.DropDownDiv.clearContent();

        const div = ScratchBlocks.DropDownDiv.getContentDiv();
        const panel = document.createElement('div');
        panel.setAttribute('class', 'scratchColourPicker');
        div.appendChild(panel);

        this.swatches_ = [];
        this.colourPickerBindings_ = [];
        this.colourPickerNativeListeners_ = [];
        this.colourPickerDragCleanup_ = null;

        const hex = parseHex(this.getValue()) || '#000000';
        const hsv = hexToHsv(hex);
        this.hue_ = hsv[0];
        this.saturation_ = hsv[1];
        this.brightness_ = hsv[2];

        this.createHeaderDom_(panel);

        const Msg = ScratchBlocks.Msg;
        this.createSliderRow_(panel, Msg.COLOUR_HUE_LABEL || '颜色', 'hue', 360, 5);
        this.createSliderRow_(panel, Msg.COLOUR_SATURATION_LABEL || '饱和度', 'saturation', 1, 0.01);
        this.createSliderRow_(panel, Msg.COLOUR_BRIGHTNESS_LABEL || '亮度', 'brightness', 255, 2);

        this.createSwatchRow_(panel, Field.PRESETS, 'scratchColourPickerPresets');

        Field.loadRecent_();
        if (Field.recent_.length) {
            const heading = document.createElement('div');
            heading.setAttribute('class', 'scratchColourPickerSectionLabel');
            heading.textContent = isZh() ? '最近' : 'Recent';
            panel.appendChild(heading);
            this.createSwatchRow_(panel, Field.recent_, 'scratchColourPickerRecent');
        }

        ScratchBlocks.DropDownDiv.setColour('#2E3644', '#566276');
        const parentBlock = this.sourceBlock_ && this.sourceBlock_.parentBlock_;
        let category = '';
        if (parentBlock && typeof parentBlock.getCategory === 'function') {
            category = parentBlock.getCategory();
        }
        ScratchBlocks.DropDownDiv.setCategory(category || '');

        const thisField = this;
        ScratchBlocks.DropDownDiv.showPositionedByBlock(this, this.sourceBlock_, function () {
            // 收起时才记录最近使用，拖滑杆路过的中间色不会挤满这一行。
            Field.rememberRecent_(thisField.getValue());
            thisField.cleanupColourPicker_();
        });

        // 先同步当前值再画：滑杆位置/渐变/读数/预览/输入框全部按字段真实值初始化。
        this.setValue(this.getValue());
        this.updateDom_();
        this.updateSliderHandles_();
        requestAnimationFrame(() => {
            if (this.hueTrack_) {
                this.updateDom_();
                this.updateSliderHandles_();
            }
        });
    };

    proto.dispose = function () {
        this.cleanupColourPicker_();
        if (originalDispose) {
            originalDispose.call(this);
        }
    };
}