import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { strToU8, strFromU8, unzipSync, zipSync } from "fflate";

const 默认来源 =
  "https://github.com/ChenZhu-Xie/rime-snow-pinyin/releases/download/v0.3.14/snow-pinyin-build.zip";
const 旧版预览包摘要 =
  "5358be2798dccb527e31b28aa2a1feda2ddc7e9fd924b481a6b9be3ee7d1da0e";

export const 方案 = [
  "sipin",
  "lanpin",
  "yipin",
  "landao",
  "qingyun",
  "hedao",
  "hepin",
  "jiandao",
  "sanpin",
  "liandao",
  "huandao",
].map((id) => "snow_" + id);

export function 网页包(data: Uint8Array, sha256: string) {
  if (createHash("sha256").update(data).digest("hex") !== sha256.toLowerCase())
    throw new Error("方案包 SHA-256 不匹配");

  const files = unzipSync(data, {
    filter({ name }) {
      if (/^\/|[:\\]|(?:^|\/)\.\.(?:\/|$)/.test(name))
        throw new Error("方案包路径异常：" + name);
      // 旧版预览包也包含桌面浮窗，网页只需编译数据、Lua 和固顶表。
      return (
        !name.startsWith("lua/snow/bin/") &&
        !/\.(exe|dll|dylib|so)$/i.test(name) &&
        /^(build\/|lua\/|snow_\w+\.fixed\.txt$)/.test(name)
      );
    },
  });
  const config = files["build/default.yaml"];
  if (!config) throw new Error("缺少 build/default.yaml");
  for (const file of ["lua/snow/snow.lua", "build/snow_pinyin.table.bin"]) {
    if (!files[file]?.length) throw new Error("缺少 " + file);
  }
  const schemaList =
    strFromU8(config).match(
      /^schema_list:[^\n]*\n(?:[ \t]+[^\n]*\n?)*/m,
    )?.[0] ?? "";
  const menu = new Set(
    Array.from(
      schemaList.matchAll(/^\s*-\s+schema:\s+(\w+)\s*$/gm),
      (m) => m[1],
    ),
  );
  for (const id of 方案) {
    if (
      !menu.has(id) ||
      !files[`build/${id}.schema.yaml`]?.length ||
      !files[`${id}.fixed.txt`]?.length
    )
      throw new Error("方案菜单、编译文件或固顶表不完整：" + id);
  }
  // 仅适配已核对的旧包。差异来自方案仓库 bd21668 的生成结果。
  if (sha256.toLowerCase() === 旧版预览包摘要) {
    const file = "snow_sanpin.fixed.txt";
    let table = strFromU8(files[file]);
    for (const [before, after] of [
      [
        "# 按当前布局、通用字词与频率独立生成；单字选字与现行布局统一，保留经典二简词与 630 词合同。\n# 单字\n",
        "# 按当前布局、通用字词与频率独立生成；单字选字与现行布局统一，经典二简先行，声辅 105 个单字，声辅辅 525 个槽允许留空。\n# 单字\n",
      ],
      [
        "za\t再\nzai\t总量\nzao\t再次\nzau\t最后\n",
        "za\t再\nzaa\t在建\nzai\t总量\nzao\t资料\nzau\t最后\n",
      ],
    ]) {
      table = table.replace(before, after);
    }
    if (
      createHash("sha256").update(table).digest("hex") !==
      "f1ece5cbbe18a57ae4fce6a70854734ad0c1cc9fc91b75bb8a95d1541adab21a"
    )
      throw new Error("冰雪三拼固顶表与预期不符");
    files[file] = strToU8(table);
  }
  // 网页端按 ZIP 顺序写入虚拟文件系统。部分打包工具只写文件，需先补齐父目录。
  const dirs: Record<string, Uint8Array> = {};
  for (const name of Object.keys(files)) {
    for (let i = name.indexOf("/"); i >= 0; i = name.indexOf("/", i + 1)) {
      dirs[name.slice(0, i + 1)] ??= new Uint8Array();
    }
  }
  return zipSync({ ...dirs, ...files }, { level: 6 });
}

export async function 安装(source: string, sha256: string, target: string) {
  if (!/^[a-f\d]{64}$/i.test(sha256))
    throw new Error("请为指定的方案包提供 SNOW_BUILD_SHA256");
  let data: Uint8Array;
  if (/^https:\/\//i.test(source)) {
    const response = await fetch(source);
    if (!response.ok)
      throw new Error("方案包下载失败，HTTP " + response.status);
    data = new Uint8Array(await response.arrayBuffer());
  } else {
    if (source.includes("://") || resolve(source) === resolve(target))
      throw new Error("请指定 HTTPS 地址或独立的本地 ZIP 路径");
    data = await readFile(source);
  }
  const archive = 网页包(data, sha256);
  await mkdir(dirname(resolve(target)), { recursive: true });
  const temp = target + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temp, archive, { flag: "wx" });
    await rename(temp, target);
  } finally {
    await rm(temp, { force: true });
  }
}

if (import.meta.main) {
  const { SNOW_BUILD_SOURCE, SNOW_BUILD_SHA256 } = process.env;
  await 安装(
    SNOW_BUILD_SOURCE || 默认来源,
    SNOW_BUILD_SHA256 || (SNOW_BUILD_SOURCE ? "" : 旧版预览包摘要),
    "public/snow-pinyin-build.zip",
  );
}
