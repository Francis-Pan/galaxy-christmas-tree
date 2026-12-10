# 星河圣诞树 · Galaxy Christmas Tree

用 WebGL 粒子程序化生成的 3D 圣诞树，纯静态单页，无需后端、不依赖任何 CDN。
上传到 GitHub 并开启 GitHub Pages 后，别人打开网址就能直接看，支持手机与电脑。

> 原创实现：只借鉴了"粒子圣诞树"这一视觉方向，代码、着色器、配色与所有动画均为独立编写。

---

## 立刻看效果

部署完成后地址形如：

```
https://<你的用户名>.github.io/galaxy-christmas-tree/
```

---

## 玩法

| 操作 | 效果 |
| --- | --- |
| 拖拽 / 单指拖动 | 旋转视角 |
| 滚轮 / 双指捏合 | 缩放 |
| 点击画面 | 在点击位置撒出一片星光（带音效） |
| `空格` | 暂停 / 继续自动旋转 |
| `X` | 圣诞树 ⇄ 星云散开 |
| `M` | 开关圣诞音乐（Jingle Bells，浏览器实时合成） |
| `F` | 全屏 |
| `R` | 重置视角 |
| `H` | 收起 / 展开底部控制栏 |
| 点击标题 | 可直接编辑祝福语，回车保存（存在浏览器本地） |

底部控制栏另有主题配色（粉金 / 冰蓝 / 极光 / 玫瑰紫）、画质三档、截图（导出 PNG）。

## URL 参数

可以在网址后面拼接，用来锁定某一套观感（适合做投屏、车机、大屏展示）：

```
?theme=rose|ice|aurora|violet     主题配色
?quality=low|medium|high          画质档位
?mode=webgl|2d                    强制 WebGL / 强制低配降级路径
?greeting=Merry%20Christmas       自定义祝福语
```

例：`https://<用户名>.github.io/galaxy-christmas-tree/?theme=ice&quality=high`

---

## 部署到 GitHub Pages（3 分钟）

**方式一：网页上传（无需装 Git）**

1. 打开 <https://github.com/new>，仓库名填 `galaxy-christmas-tree`，选 **Public**，点 Create repository
2. 进入仓库 → **Add file → Upload files**，把本项目里的 `index.html`、`assets/` 整个目录、`README.md` 一起拖进去，Commit
3. 仓库 **Settings → Pages** → Source 选 **Deploy from a branch** → 分支 `main`、目录 `/ (root)` → Save
4. 等 1～2 分钟，访问 `https://<用户名>.github.io/galaxy-christmas-tree/`

**方式二：命令行**

```bash
git clone https://github.com/<用户名>/galaxy-christmas-tree.git
cd galaxy-christmas-tree
# 把 index.html 和 assets/ 放进来
git add .
git commit -m "add galaxy christmas tree"
git push
```

再到 Settings → Pages 开启即可。

> 仓库根目录的 `.nojekyll` 空文件用来跳过 Jekyll 处理，别删掉。

## 本地预览

```bash
cd galaxy-christmas-tree
python3 -m http.server 8080
# 浏览器打开 http://127.0.0.1:8080/
```

必须用本地服务器打开（`file://` 直接双击会因 ES Module 跨域限制而白屏）。

---

## 技术实现

- **渲染**：Three.js（本地打包，无外链）+ WebGL2 自定义 GLSL 点精灵着色器，加色混合做泛光
- **粒子构成**：螺旋锥面树体（约 78% 贴灯带、22% 内部填充做体积）、三道倾斜光环、顶部星尘、飘雪、远景星空、点击爆发粒子
- **状态插值**：每颗粒子存"出生位置 / 树体位置 / 星云位置"三套坐标，在顶点着色器里按权重插值，实现开场汇聚与星云散开
- **体积感**：按粒子法向与视线夹角衰减背面亮度，让锥体轮廓立起来而不糊成一团
- **顶星**：Canvas 程序化绘制五角星贴图 + 独立柔光层，不依赖图片文件
- **交互**：自写轨道控制（拖拽 / 滚轮 / 双指捏合 / 惯性 / 自动旋转），无额外依赖
- **音频**：Web Audio 实时合成，无音频文件
- **自适应**：按设备与屏幕尺寸自动选粒子数与 DPR 上限，移动端降档；不支持 WebGL2 时给出提示

## 目录结构

```
galaxy-christmas-tree/
├── index.html              入口页（样式 + 界面结构）
├── assets/
│   ├── main.js             全部交互与渲染逻辑
│   └── three.module.min.js Three.js 运行时
├── .nojekyll               跳过 Jekyll（GitHub Pages 必需）
└── README.md
```

## 浏览器兼容

Chrome / Edge / Safari / Firefox 近两年版本均可。iPhone、iPad、安卓手机浏览器正常。
若提示"无法启动 3D 场景"，请在浏览器设置里开启"硬件加速"或更换现代浏览器。

## License

MIT
