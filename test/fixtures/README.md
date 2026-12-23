# Dusttrust（仅供学习）

原始 SB3 按字节拆成三个文件。回归测试直接读取分片，自动校验完整工程的 SHA-256。

在仓库根目录运行 `node scripts/dusttrust.js` 即可还原为 `build/dusttrust.sb3`，已有同名文件时会停止。

安装仓库依赖后，运行 `node --test test/dusttrust.test.js` 检查素材完整性和编译诊断。测试通过仅表示未超出已知诊断数量，尚未验证完整游戏行为。
