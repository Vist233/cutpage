<div align="center">

# cutpage

**一个 HTML 文件的视频剪辑器。**<br>
不安装，不注册，不上传，没有水印。660 KB。

[English](README.md) | 简体中文

<img src="docs/editor-zh.png" width="900" alt="cutpage：左边是素材，中间是画面，下面是带片段、文字和音乐的时间线">
</div>

## 开始

1. 下载 [`cutpage.html`](https://github.com/Vist233/cutpage/releases/latest/download/cutpage.html)。
2. 在电脑上用 Chrome 或 Edge 打开。
3. 把视频拖进去。

断网也能用，素材不会离开你的电脑。

## 功能

- **剪切、修剪、排序、拼接**：时间线上能看到画面和声音波形，每一步都能撤销。
- **删掉停顿**：一键找出口播或录屏里的停顿并删除，多安静、多长才删由你决定。
- **文字和字幕**：文字可以在画面里直接拖动，支持打开和保存 `.srt`、`.vtt`。
- **音乐和图片**：给视频配乐，分别调音量。
- **变速**：0.25 到 4 倍。
- **16:9、9:16、1:1、4:5** 一键切换，可以填满画面，也可以完整显示并加模糊背景。
- **导出 MP4**：720p 到 4K，24 到 60 帧。由你自己的浏览器编码，能用显卡时会用显卡。
- 中文和英文界面。

| 按键 | 作用 | 按键 | 作用 |
|---|---|---|---|
| 空格 | 播放、暂停 | ← → | 移动一帧（加 Shift 移动一秒） |
| S | 在播放头处分割 | Ctrl/⌘ Z | 撤销（加 Shift 重做） |
| Delete | 删除选中的部分 | Ctrl/⌘ 滚轮 | 缩放时间线 |

## 说明

- **浏览器**：在 Chrome 和 Firefox 上做了自动测试，Safari 没有测试过。手机屏幕太小，不适合使用。
- **格式**：MP4、MOV、WebM、MKV、MP3、WAV、OGG、FLAC 等，取决于浏览器能否解码。iPhone 的 HEVC 视频能不能打开取决于电脑。
- **声音**：浏览器不能写 AAC 时（Linux 上的 Chrome、Firefox），MP4 里的声音是 Opus。多数播放器支持，部分手机和剪辑软件不支持。
- **暂时不能保存工程**：请在关闭标签页之前导出，关闭时会提醒。
- 只有一条视频轨道，没有转场、特效和自动字幕。需要这些请用 [OpenCut](https://github.com/OpenCut-app/OpenCut)、Kdenlive 或达芬奇。
- 变速时声音的音调也会变。
- 速度参考：33 秒的 1080p 预告片，在 8 核云服务器上不用显卡导出 720p，用时 22 秒（`node test/speed.mjs`）。

## 参与开发

```sh
npm install && npx playwright install chrome     # 测试还需要 ffmpeg
npm test     # 生成 cutpage.html，在 Chrome 里剪辑真实文件，并测量导出的视频
```

`src/` 里是原生 JavaScript。读写视频文件靠优秀的 [Mediabunny](https://mediabunny.dev)（MPL-2.0），底层是 WebCodecs。

MIT 许可证；文件内包含 Mediabunny，采用 [MPL-2.0](https://github.com/Vanilagy/mediabunny/blob/main/LICENSE)。上图画面：*Big Buck Bunny*，© Blender Foundation，CC BY 3.0。
