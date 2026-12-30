import { execFile } from 'node:child_process'
import { join } from 'node:path'

// 仅执行固定脚本，PNG 从标准输入读取。反射调用 AsTask 用于等待 WinRT 异步操作。
const recognize = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$stage = 10
try {
  $bytes = [Convert]::FromBase64String([Console]::In.ReadToEnd())
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation?1'
  } | Select-Object -First 1
  function Wait-FoliaOperation($operation, [Type]$resultType) {
    $task = $asTask.MakeGenericMethod($resultType).Invoke($null, @($operation))
    return $task.GetAwaiter().GetResult()
  }

  $languages = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType=WindowsRuntime]::AvailableRecognizerLanguages
  if ($env:FOLIA_OCR_LANG -eq 'list') {
    [Console]::Write(($languages | ForEach-Object { $_.LanguageTag }) -join ',')
    exit 0
  }
  if (!$languages.Count) { exit 11 }
  if ($env:FOLIA_OCR_LANG) {
    $chosen = $languages | Where-Object { $_.LanguageTag -eq $env:FOLIA_OCR_LANG } | Select-Object -First 1
    if (!$chosen) { exit 14 }
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($chosen)
    if (!$engine) { exit 14 }
  }
  $zh = $languages | Where-Object { $_.LanguageTag -like 'zh-*' } | Select-Object -First 1
  if (!$engine -and $zh) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($zh) }
  if (!$engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages() }
  if (!$engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($languages[0]) }
  if (!$engine) { exit 11 }

  $stage = 12
  $memory = [IO.MemoryStream]::new($bytes, $false)
  $stream = [IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memory)
  $decoderType = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType=WindowsRuntime]
  $decoder = Wait-FoliaOperation ($decoderType::CreateAsync($stream)) $decoderType
  $bitmap = Wait-FoliaOperation ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
  $stage = 13
  $result = Wait-FoliaOperation ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
  [Console]::Write(($result.Lines | ForEach-Object { $_.Text }) -join [Environment]::NewLine)
} catch { exit $stage }
finally {
  if ($bitmap) { $bitmap.Dispose() }
  if ($stream) { $stream.Dispose() }
  if ($memory) { $memory.Dispose() }
}
`

export async function ocrLanguages() {
  const result=await runEngine('','list')
  return result.split(',').filter(Boolean)
}

export async function windowsOcr(image:string,language=''): Promise<string> {
  if (process.platform !== 'win32') throw Error('离线文字识别需要 Windows')
  const prefix = 'data:image/png;base64,'
  if (typeof image !== 'string' || !image.startsWith(prefix)) throw Error('请选择 PNG 框选图片')
  const data = image.slice(prefix.length)
  if (data.length > 16 * 1024 * 1024) throw Error('图片过大，请缩小框选范围')
  if (data.length < 32 || !data.startsWith('iVBORw0KGgo') || data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data))
    throw Error('PNG 图片格式有误，请重新框选')
  const header = Buffer.from(data.slice(0,32),'base64')
  if (header.length !== 24) throw Error('PNG 图片头不完整')
  const width = header.readUInt32BE(16), height = header.readUInt32BE(20)
  if (!width || !height || width * height > 12e6) throw Error('PNG 图片尺寸无效或过大，请重新框选')
  if(typeof language!=='string' || (language && !/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(language))) throw Error('识别语言无效')
  return runEngine(data,language)
}

function runEngine(data:string,language:string):Promise<string> {
  const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  return new Promise((resolve, reject) => {
    const child = execFile(exe, ['-NoLogo','-NoProfile','-NonInteractive','-Command',recognize],
      { env:{...process.env,FOLIA_OCR_LANG:language}, windowsHide:true, timeout:20000, encoding:'utf8', maxBuffer:2*1024*1024 }, (error, stdout) => {
        if (error) {
          const message = error.killed ? '离线识别超时，请缩小框选范围' :
            error.code === 11 ? '没有可用的 OCR 语言包，请在 Windows 语言设置中添加文字识别功能' :
            error.code === 12 ? '无法解码 PNG 图片，请重新框选' :
            error.code === 14 ? '所选 OCR 语言不可用，请在 Windows 语言选项中安装对应的文字识别功能' :
            error.code === 13 ? 'Windows 识别失败，请缩小框选范围或调整清晰度' :
            '无法启动 Windows 离线文字识别，请检查系统 OCR 功能和 Windows PowerShell'
          reject(Error(message))
        } else if (language==='list') resolve(stdout.trim())
        else if (!stdout.trim()) reject(Error('未识别到文字，请放大页面后重新框选'))
        // 中文引擎会把逐字识别的结果用空格拼接，去掉这些空格并保留英文分词和换行。
        else resolve(stdout.trim().replace(/(?<=[\p{Script=Han}，。！？、：；（）【】《》“”‘’…]) +(?=[\p{Script=Han}，。！？、：；（）【】《》“”‘’…])/gu,''))
      })
    child.stdin?.on('error', () => reject(Error('无法将框选图片传入 Windows 识别引擎')))
    child.stdin?.end(data,'ascii')
  })
}
