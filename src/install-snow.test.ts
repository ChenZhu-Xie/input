import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { strToU8, unzipSync, zipSync } from "fflate";
import { 安装, 方案, 网页包 } from "./install-snow";

const 摘要 = (data: Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

function 样本() {
  const files: Record<string, Uint8Array> = {
    "build/default.yaml": strToU8(
      "schema_list:\n" + 方案.map((id) => "  - schema: " + id).join("\n"),
    ),
    "lua/snow/snow.lua": strToU8("return {}"),
    "lua/snow/bin/snow-keymap-linux": strToU8("native"),
    "lua/snow/bin/snow-keymap-windows.exe": strToU8("native"),
    "lua/snow/bin/snow_path_provider.dll": strToU8("native"),
    "build/snow_pinyin.table.bin": new Uint8Array([0, 255, 1]),
  };
  for (const id of 方案) {
    files[`build/${id}.schema.yaml`] = strToU8(id);
    files[`${id}.fixed.txt`] = strToU8("zaa\t自定义\nzao\t再次\n");
  }
  return files;
}

test("保留十一套网页输入数据和二进制词典，排除桌面浮窗", () => {
  const files = 样本();
  const data = zipSync(files);
  const result = unzipSync(网页包(data, 摘要(data)));
  assert.equal(方案.length, 11);
  const names = Object.keys(result);
  for (const dir of ["build/", "lua/", "lua/snow/"]) {
    assert.ok(names.includes(dir));
    assert.equal(
      names.find((name) => name.startsWith(dir)),
      dir,
    );
  }
  assert.ok(!names.includes("lua/snow/bin/"));
  assert.equal(
    new TextDecoder().decode(result["snow_sanpin.fixed.txt"]),
    "zaa\t自定义\nzao\t再次\n",
  );
  for (const [name, value] of Object.entries(files)) {
    if (name.startsWith("lua/snow/bin/")) assert.equal(result[name], undefined);
    else assert.deepEqual(result[name], value);
  }
});

test("拒绝异常路径、菜单缺项和不完整的方案包", () => {
  for (const key of [
    "build/default.yaml",
    "lua/snow/snow.lua",
    "build/snow_pinyin.table.bin",
    "build/snow_hepin.schema.yaml",
    "snow_liandao.fixed.txt",
    "menu",
    "path",
  ]) {
    const files = 样本();
    if (key === "menu")
      files["build/default.yaml"] = strToU8(
        "schema_list: []\nother:\n" +
          方案.map((id) => "  - schema: " + id).join("\n"),
      );
    else if (key === "path") files["lua/../outside"] = strToU8("x");
    else delete files[key];
    const data = zipSync(files);
    assert.throws(() => 网页包(data, 摘要(data)), /缺少|不完整|路径异常/);
  }
});

test("本地安装校验摘要后才替换旧包", async () => {
  const dir = await mkdtemp(join(tmpdir(), "snow-web-"));
  try {
    const source = join(dir, "source.zip");
    const target = join(dir, "target.zip");
    const data = zipSync(样本());
    await writeFile(source, data);
    await writeFile(target, "旧包");
    await assert.rejects(安装(source, "", target), /SNOW_BUILD_SHA256/);
    await assert.rejects(安装(source, "0".repeat(64), target), /不匹配/);
    assert.equal(await readFile(target, "utf8"), "旧包");
    await 安装(source, 摘要(data), target);
    assert.ok(unzipSync(await readFile(target))["snow_sanpin.fixed.txt"]);
    assert.deepEqual((await readdir(dir)).sort(), ["source.zip", "target.zip"]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
