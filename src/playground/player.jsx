/**
 * Copyright (C) 2021 Thomas Weber
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import './import-first';

import React from 'react';

import Interface from './render-interface.jsx';
import render from './app-target.js';

// 「查看作品页面」会先存下编辑器标签页会话再跳到本页：
// 根组件必须同步挂载（插件依赖 AppState 在首帧就绪），
// 会话由 Interface 在挂载后异步读出并载入快照；无会话时仍走 TurboWarp 首页。
render(<Interface
    isPlayerOnly
    skyPlayerLoadSession
/>);
