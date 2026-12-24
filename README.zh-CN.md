<div align="center">

# cutpage

**大处你定，细处交给 AI。一个 HTML 文件的视频剪辑器。**<br>
不安装，不注册，不上传，没有水印。740 KB。

[English](README.md) | 简体中文

<img src="docs/editor-zh.png" width="900" alt="cutpage：左边是素材，中间是画面，下面是带片段、文字和音乐的时间线">
</div>

## 开始

**[在线直接用](https://cutpage.zhangyvjing.com/)**（素材同样不离开你的电脑），或者存成文件：

1. 下载 [`cutpage.html`](https://github.com/Vist233/cutpage/releases/latest/download/cutpage.html)。
2. 在电脑上用 Chrome 或 Edge 打开。
3. 把视频拖进去。

断网也能用（只有语音识别需要先下载一次），素材不会离开你的电脑。

## 功能

- **剪切、修剪、排序、拼接**：时间线上能看到画面和声音波形，每一步都能撤销。
- **删掉停顿**：一键找出口播或录屏里的停顿并删除，多安静、多长才删由你决定。
- **文字和字幕**：文字可以在画面里直接拖动，支持打开和保存 `.srt`、`.vtt`。
- **画中画**：把视频、图片或标志叠在画面上，拖动位置，调整大小。
- **裁剪、旋转、镜像、淡入淡出、调色**：放大局部，转正横过来的手机视频，调亮度、对比度和饱和度。
- **音乐、图片、旁白**：给视频配乐，或者边放边录自己的声音。
- **变速**：0.25 到 4 倍，人声不变调。
- **16:9、9:16、1:1、4:5** 一键切换，可以填满画面，也可以完整显示并加模糊背景。
- **自动保存**：关掉标签页，下次打开接着剪。
- **导出 MP4**：720p 到 4K，24 到 60 帧。由你自己的浏览器编码，能用显卡时会用显卡。也可以把一帧画面存为 PNG。
- 中文和英文界面。

| 按键 | 作用 | 按键 | 作用 |
|---|---|---|---|
| 空格 | 播放、暂停 | ← → | 移动一帧（加 Shift 移动一秒） |
| S | 在播放头处分割 | Ctrl/⌘ Z | 撤销（加 Shift 重做） |
| D | 复制选中的部分 | Ctrl/⌘ 滚轮 | 缩放时间线 |
| Delete | 删除选中的部分 | | |

## 和你的 AI 一起剪

1. 点“打开文件夹”（Chrome 或 Edge），选择放视频的文件夹。
2. 在这个文件夹里启动你的 AI。能读写文件的智能体都行：不装插件，不开服务。
3. 点“让 AI 来剪”，复制那段话，发给你的 AI。

<div align="center"><img src="docs/folder-zh.png" width="900" alt="打开的文件夹：左边是素材，中间是画面，右边列出 AI 做了什么"><br><sub>图中的步骤由脚本演示（<code>docs/folder.mjs</code>）。</sub></div>

**你**排好顺序，粗剪几刀，说出想要什么：可以对整个视频说，对一个片段说，也可以对某一刻说（“在这里留话”）。“就这样，别动”“不要声音”“限定时间”是硬规定，AI 的操作违反了，cutpage 会直接拒绝。

**AI** 做细活，每处改动你马上能看到。它可以：
- 看成片和原始素材，读出每个字是什么时候说的，找出停顿、镜头切换和音乐节拍；
- 剪掉口误和重复，按说话内容加字幕，说话时压低音乐，推近某个细节，遮住人脸或地址，让两个片段叠化；
- 检查自己的活：黑屏、切在声音中间、来不及读的字、过大的声音。

**最后由你判断。**“AI 做了什么”列出每一步，点一下跳过去，不满意就撤回，满意就点“可以”。

原理：剪辑就是文件夹里的 `cutpage.json`。AI 把步骤写进 `cutpage-ai/do.json`，从 `cutpage-ai/done.json` 读结果，`cutpage-ai/HOW.md` 向它说明全部 27 个工具。标签页要保持打开，可以放在后台。

能操作浏览器的 AI 不用文件夹也能剪：`cutpage.help()` 说明一切，`await cutpage.run("cut_out", { ranges: [[2, 4]] })` 执行一步，指针会显示它在改哪里。浏览器支持 [WebMCP](https://github.com/webmachinelearning/webmcp) 时也会提供同样的工具，不过这个标准还在变。

cutpage 自己不上传任何内容，语音在你的电脑上识别。AI 看到的内容会发给它的服务商。在线版用 Cloudflare 统计访问量，接触不到你的素材；下载的文件里没有统计。

## 说明

- **浏览器**：在 Chrome 和 Firefox 上做了自动测试，Safari 没有测试过。页面能适应手机大小的窗口，但在电脑上用舒服得多。
- **格式**：MP4、MOV、WebM、MKV、MP3、WAV、OGG、FLAC 等，取决于浏览器能否解码。iPhone 的 HEVC 视频能不能打开取决于电脑。
- **声音**：浏览器不能写 AAC 时（Linux 上的 Chrome、Firefox），MP4 里的声音是 Opus。多数播放器支持，部分手机和剪辑软件不支持。
- **剪辑保存在哪里**：在这个浏览器里，素材也会存一份，所以大视频需要同样大的剩余空间。同时只保存一个剪辑，点“新建”会清除。隐私窗口不会保存，页面会提示。浏览器之外只有导出的成片。
- 没有动画标题、特效库、绿幕和防抖。需要这些请用 [OpenCut](https://github.com/OpenCut-app/OpenCut)、Kdenlive 或达芬奇。
- **打开文件夹**只支持 Chrome 和 Edge。按说话内容加字幕用的是 Whisper：约 80 MB，更准的一档约 210 MB，首次使用时从 jsDelivr 和 Hugging Face 下载。人名和同音字会听错，中文可能输出繁体，字幕请自己看一遍。
- 速度参考：33 秒的 1080p 预告片，在 8 核云服务器上不用显卡导出 720p，用时 22 秒（`node test/speed.mjs`）。

## 参与开发

```sh
npm install && npx playwright install chrome     # 测试还需要 ffmpeg
npm test                # 生成 cutpage.html，在 Chrome 里剪辑真实文件，并测量导出的视频
npm run test:folder     # Linux：在真实的 Chrome 里打开真实文件夹，需要 xvfb、openbox 和 xdotool
```

`src/` 里是原生 JavaScript。读写视频文件靠优秀的 [Mediabunny](https://mediabunny.dev)（MPL-2.0），底层是 WebCodecs。

MIT 许可证；文件内包含 Mediabunny，采用 [MPL-2.0](https://github.com/Vanilagy/mediabunny/blob/main/LICENSE)。上图画面：*Big Buck Bunny*，© Blender Foundation，CC BY 3.0。
