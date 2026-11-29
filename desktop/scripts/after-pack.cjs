const fs = require('node:fs');
const path = require('node:path');

function resolvePackageDir(pkgName, startDir, stopDir) {
  let current = path.resolve(startDir);
  const rootStop = path.resolve(stopDir);

  while (true) {
    const candidate = path.join(current, 'node_modules', pkgName);
    if (fs.existsSync(path.join(candidate, 'package.json'))) {
      return candidate;
    }
    if (current === rootStop) break;
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return null;
}

function copyDirWithoutNestedNodeModules(srcDir, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyDirWithoutNestedNodeModules(srcPath, destPath);
    } else if (entry.isSymbolicLink()) {
      const realTarget = fs.realpathSync(srcPath);
      const stat = fs.statSync(realTarget);
      if (stat.isDirectory()) {
        copyDirWithoutNestedNodeModules(realTarget, destPath);
      } else {
        fs.copyFileSync(realTarget, destPath);
      }
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

exports.default = async function afterPack(context) {
  const desktopDir = path.resolve(__dirname, '..');
  const repoRoot = path.resolve(desktopDir, '..');
  const backDir = path.join(repoRoot, 'back');
  const srcNodeModules = path.join(backDir, 'node_modules');
  const destBackDir = path.join(context.appOutDir, 'resources', 'back');
  const destNodeModules = path.join(destBackDir, 'node_modules');

  if (!fs.existsSync(srcNodeModules)) {
    throw new Error(`[afterPack] Pasta back/node_modules não encontrada em: ${srcNodeModules}`);
  }

  const backPkg = JSON.parse(fs.readFileSync(path.join(backDir, 'package.json'), 'utf8'));
  const queue = Object.keys(backPkg.dependencies || {}).map((name) => ({
    name,
    fromDir: backDir,
  }));

  const visitedRelPaths = new Set();

  while (queue.length > 0) {
    const { name, fromDir } = queue.shift();
    const resolvedDir = resolvePackageDir(name, fromDir, backDir);
    if (!resolvedDir) continue;

    const relPath = path.relative(srcNodeModules, resolvedDir);
    if (relPath.startsWith('..') || visitedRelPaths.has(relPath)) continue;
    visitedRelPaths.add(relPath);

    const targetDir = path.join(destNodeModules, relPath);
    copyDirWithoutNestedNodeModules(resolvedDir, targetDir);

    const pkgJsonPath = path.join(resolvedDir, 'package.json');
    if (!fs.existsSync(pkgJsonPath)) continue;

    const pkgJson = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf8'));
    const childDeps = new Set([
      ...Object.keys(pkgJson.dependencies || {}),
      ...Object.keys(pkgJson.optionalDependencies || {}),
      ...Object.keys(pkgJson.peerDependencies || {}),
    ]);

    for (const depName of childDeps) {
      queue.push({ name: depName, fromDir: resolvedDir });
    }
  }

  // Copia o cliente gerado pelo Prisma (.prisma/client + query engine nativo)
  const dotPrismaSrc = path.join(srcNodeModules, '.prisma');
  if (fs.existsSync(dotPrismaSrc)) {
    fs.cpSync(dotPrismaSrc, path.join(destNodeModules, '.prisma'), { recursive: true });
  }

  console.log(
    `[HAWK afterPack] ${visitedRelPaths.size} pacotes de runtime do back (+ .prisma) copiados para resources/back/node_modules.`,
  );
};
