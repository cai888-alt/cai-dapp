# 视觉与依赖

## 财神主视觉

- 生成模式：内置 `image_gen` 图像生成工具；全新生成，没有使用参考照片。
- 网站文件：`frontend/assets/caishen.webp`，900 × 900。
- 图像经 Sharp 压缩转为 WebP，网页中通过 CSS 布局；香炉、香、烟雾和文字由页面独立绘制。
- 图标：`frontend/assets/favicon.svg`；其余装饰为 HTML/CSS。
- 字体：设备已有的中文宋体/黑体后备字体，无第三方字体网络请求。

使用的生成提示词：

> Use case: stylized-concept. Asset type: finished hero illustration for a Chinese God of Wealth themed DApp. Create a refined luxury sculptural illustration of Caishen, the traditional Chinese God of Wealth, as a warm benevolent seated figure with a dignified smiling face, long dark flowing beard, ornate imperial winged hat and deep vermilion robes with intricate brushed gold embroidery, holding a single gold ingot in both hands. Frontal symmetrical composition, full seated figure centered, occupies 82% of the square image, richly detailed gold throne, subtle thin circular gold halo. Sophisticated polished carved sculpture and museum quality metallic craft, not childish, not cartoon mascot, not photoreal human. Background is uniform nearly-black burgundy (#160b0d), with soft dark red vignette and subtle warm gold highlights, seamlessly fading near all image edges. Leave bottom 12% dark and quiet for a separate interactive incense burner overlay. Beautiful selective studio lighting, bronze, aged gold, rich red lacquer, exquisite premium Chinese cultural art. No lettering, no words, no watermark, no charts, no coin logos, no financial claims. Square canvas.

## ethers

`frontend/vendor/ethers.min.js` 固定为 ethers 6.17.0 的 ESM 发行版，使用 MIT 许可证。许可证保存在相邻的 `ethers.LICENSE.md`。当前仅用于地址格式/校验和与只读钱包连接。

上游：[ethers.js](https://github.com/ethers-io/ethers.js)，包发行来源：[jsDelivr npm ethers@6.17.0](https://cdn.jsdelivr.net/npm/ethers@6.17.0/dist/ethers.min.js)。

## 声音

- `frontend/assets/audio/incense-garden.wav`：约 45.71 秒循环国风轻音乐「一炷清香」。用五声音阶编排，程序合成拨弦、轻铃和柔和低音，没有采样现成歌曲。生成源码为 `scripts/generate-music.mjs`。
- `frontend/assets/audio/incense-bell.wav`：2.2 秒点香提示铃声，同样由上述脚本合成。
- `frontend/assets/audio/gongxi-facai.wav`：约 1.93 秒「恭喜发财」男声，由本机 Windows 已安装的 Microsoft Kangkang 中文语音合成为 WAV。不是浏览器临时调用的语音，也没有模仿特定真人。
- 所有音频随静态网站提供，无第三方音频外链。首次播放需要用户点击；音量和音效开关可调，页面隐藏时暂停，领取语音会压低背景音乐。
