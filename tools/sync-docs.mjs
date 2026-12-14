/*
 * 把 dist/ 同步为 docs/ —— GitHub Pages「Deploy from a branch /docs」的发布目录。
 * 用法：node tools/sync-docs.mjs  （npm run build 已自动串接）
 *
 * 为什么用 docs/ 而不是 GitHub Actions：
 *   本仓库用 gh CLI 的 OAuth token 推送，该 token 没有 `workflow` scope，
 *   通过 git 提交 .github/workflows/*.yml 会被 GitHub 拒绝。
 *   分支部署不需要任何 workflow 文件与额外权限，且免费账户长期稳定。
 */
import { cp, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const docs = join(root, 'docs');
await rm(docs, { recursive: true, force: true });
await cp(join(root, 'dist'), docs, { recursive: true });
console.log('docs/ 已与 dist/ 同步（GitHub Pages 分支部署目录）');
