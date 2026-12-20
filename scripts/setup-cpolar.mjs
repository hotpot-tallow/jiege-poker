import { createInterface } from 'node:readline/promises'
import { stdin as input, stdout as output } from 'node:process'
import { join } from 'node:path'
import { project } from '../app/http.js'
import { prepareCpolar, saveCpolarConfig } from '../app/cpolar.js'

const data = join(project, '.local')
const rl = createInterface({ input, output })

try {
  console.log('\n  杰哥扑克 · 配置国内加速通道（cpolar 免费国内节点）\n')
  console.log('  1. 打开 https://dashboard.cpolar.com/auth （没账号可免费注册，建议用国内节点）')
  console.log('  2. 复制页面中的「您的隧道 Authtoken」\n')
  const token = (await rl.question('  请粘贴 cpolar Authtoken（回车确认）: ')).trim()
  if (!token) {
    console.log('\n  未输入令牌，已取消配置。')
    process.exitCode = 1
  } else {
    const region = ((await rl.question('  选择国内节点 [直接回车默认 cn_top，也可输入 cn]: ')).trim() || 'cn_top')
    const cfg = await saveCpolarConfig(data, token, region)
    await prepareCpolar(data)
    console.log(`\n  ✅ 配置完成！已启用国内节点（${cfg.region}）。`)
    console.log('  以后直接双击「启动杰哥扑克.bat」，就会自动走国内低延迟通道。\n')
  }
} catch (error) {
  console.error('\n  配置失败：', error instanceof Error ? error.message : String(error))
  process.exitCode = 1
} finally {
  rl.close()
}
