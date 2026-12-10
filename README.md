# untitled (process)

手写日记网站的本地项目。整个流程**不用 AI**：一个 Python 脚本处理照片，一个 JavaScript 文件在网页上把字“写”出来。你随时可以自己跑，不需要来聊天框找我。

```
project/
├── index.html            网站首页（现在放的是 entry01，你的第一张照片）
├── test.html             两张测试照片
├── css/style.css         样式
├── js/handwriting.js     书写 + 荧光笔动画（播放器）
├── photos/               放你拍的手写照片（原图）
├── assets/hand/          处理后的结果（网页读的是这里）
└── tools/process_hand.py 照片 → 动画数据 的脚本
```

---

## 一、第一次准备（只做一次）

Mac 自带 `python3`。打开“终端”，进到这个文件夹：

```bash
cd 这个文件夹的路径          # 可以输入 cd 加空格，再把文件夹拖进终端窗口
python3 -m venv .venv
source .venv/bin/activate
pip install -r tools/requirements.txt
```

以后每次打开新的终端窗口，先运行一次 `source .venv/bin/activate`。

## 二、处理一张新的手写照片

1. 把照片放进 `photos/`，文件名就是这条 entry 的名字，比如 `photos/entry07.jpg`
2. 运行：

```bash
python3 tools/process_hand.py photos/entry07.jpg
```

一次处理全部照片：

```bash
python3 tools/process_hand.py photos/*.jpg
```

结果会出现在 `assets/hand/`：`entry07.png`、`entry07.json`，有荧光笔的话还有 `entry07.hl.png`。

照片是在**横线本**上写的，加 `--ruled`，会去掉纸上印的格线：

```bash
python3 tools/process_hand.py photos/entry01.jpg --ruled
```

照片里拍到了桌子、本子边缘也没关系，程序会自己找出纸的范围。

想检查书写顺序对不对，可以加 `--debug`，会多输出一张 `entry07_debug.png`：颜色从蓝到红就是书写的先后，黄色是识别出来的荧光笔。检查完可以删掉。

## 三、放进网页

在 `index.html` 里加一段：

```html
<article class="entry">
  <div class="hand" data-hand="assets/hand/entry07"></div>
</article>
```

可调的选项直接写在这个 div 上：

| 属性 | 作用 | 默认 |
| --- | --- | --- |
| `data-speed="30"` | 书写速度（每秒写几个字高） | 22 |
| `data-ink="#22336b"` | 墨水颜色 | #1b1b1a |
| `data-hl-color="#ffb3c7"` | 荧光笔颜色（不写就用照片里的颜色） | 自动 |
| `data-highlight="false"` | 不播放荧光笔 | 播放 |

更多选项（荧光笔速度、停顿、晕开时间）见 `js/handwriting.js` 文件开头的注释。

## 四、在自己电脑上预览

**不能直接双击 `index.html`**：浏览器出于安全原因，不允许本地文件读取图片的像素，字会出不来。要开一个本地服务器：

```bash
python3 -m http.server 8000
```

然后在浏览器打开 <http://localhost:8000>。改完代码刷新页面就能看到。按 `Ctrl + C` 关掉服务器。

如果你用 VS Code，装一个 “Live Server” 插件，右键 `index.html` → Open with Live Server，效果一样，而且保存后会自动刷新。

## 五、拍照的建议

- 深色的笔（签字笔、钢笔），不要用铅笔
- 行距宽一点，上下两行的字母不要勾在一起
- 光线均匀，纸放平、正对着拍；照片里只拍纸，不要拍到桌子
- 荧光笔用鲜艳的颜色（黄、粉、橙、绿都可以），**最好等墨水干了再划**，这样晕开的程度刚好
- 写错了划掉就好，划掉的痕迹也会被“写”出来

## 六、上线：让网站有一个 www 开头的地址

这个网站是“静态网站”：只有 HTML、CSS、JS 和图片，不需要服务器程序，所以可以免费托管。分两步：

**1. 免费托管**（任选一个）
- **Netlify**：注册后，把整个项目文件夹直接拖进网页，几秒钟就上线，会得到一个 `xxx.netlify.app` 的地址。最简单。
- **GitHub Pages**：把项目传到 GitHub 仓库，在仓库的 Settings → Pages 里打开，会得到 `用户名.github.io/仓库名`。适合以后经常更新。

**2. 买域名，连上去**（可选）
- 在域名商（如 Namecheap、Porkbun、Cloudflare）买一个域名，`.com` 一般每年十几美元，具体看域名和网站
- 在 Netlify 或 GitHub Pages 的设置里找 “Custom domain”，填上你的域名，再按它给的提示，去域名商那里加一两条 DNS 记录
- 一般几分钟到几小时生效，HTTPS 也会自动开好

`photos/` 里的原始照片不用上传，网站只用 `assets/hand/` 里的文件。
