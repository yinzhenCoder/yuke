use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    env, fs,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader},
    process::Command,
    time::timeout,
};

type Result<T> = std::result::Result<T, &'static str>;

#[cfg(windows)]
fn powershell() -> Command {
    let mut cmd = Command::new(
        PathBuf::from(env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into()))
            .join(r"System32\WindowsPowerShell\v1.0\powershell.exe"),
    );
    cmd.creation_flags(0x08000000)
        .args(["-NoProfile", "-NonInteractive", "-Command"]);
    cmd
}

#[cfg(windows)]
async fn locations(home: &Path) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    let local = PathBuf::from(
        env::var_os("LOCALAPPDATA").unwrap_or_else(|| home.join(r"AppData\Local").into_os_string()),
    );
    let mut apps = vec![
        local.join(r"Programs\Codex"),
        local.join(r"Programs\ChatGPT"),
    ];
    let mut ps = powershell();
    ps.kill_on_drop(true).arg("[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-AppxPackage OpenAI.* | Select-Object -ExpandProperty InstallLocation");
    if let Ok(Ok(out)) = timeout(Duration::from_secs(5), ps.output()).await {
        for dir in String::from_utf8_lossy(&out.stdout)
            .lines()
            .map(PathBuf::from)
            .filter(|p| p.is_absolute())
        {
            apps.extend([dir.join("app"), dir]);
        }
    }
    for dir in apps {
        paths.extend([
            dir.join(r"resources\codex.exe"),
            dir.join(r"resources\codex-cli\bin\codex.exe"),
        ]);
    }
    let roaming = PathBuf::from(
        env::var_os("APPDATA").unwrap_or_else(|| home.join(r"AppData\Roaming").into_os_string()),
    );
    let mut dirs = vec![home.join(".local/bin"), roaming.join("npm")];
    dirs.extend(
        env::split_paths(&env::var_os("PATH").unwrap_or_default()).filter(|p| p.is_absolute()),
    );
    for dir in dirs {
        paths.push(dir.join("codex.exe"));
        let root = dir.join("node_modules/@openai/codex");
        for (arch, triple) in [("x64", "x86_64"), ("arm64", "aarch64")] {
            for base in [
                root.join(format!("node_modules/@openai/codex-win32-{arch}")),
                root.clone(),
            ] {
                paths.push(base.join(format!("vendor/{triple}-pc-windows-msvc/codex/codex.exe")));
            }
        }
    }
    paths
}

#[cfg(target_os = "macos")]
async fn locations(home: &Path) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    for dir in [PathBuf::from("/Applications"), home.join("Applications")] {
        for name in ["ChatGPT", "Codex"] {
            let root = dir.join(format!("{name}.app/Contents/Resources"));
            paths.extend([root.join("codex-cli/bin/codex"), root.join("codex")]);
        }
    }
    paths.push(home.join(".local/bin/codex"));
    paths.extend(
        env::split_paths(&env::var_os("PATH").unwrap_or_default())
            .filter(|p| p.is_absolute())
            .map(|p| p.join("codex")),
    );
    paths.extend([
        PathBuf::from("/opt/homebrew/bin/codex"),
        PathBuf::from("/usr/local/bin/codex"),
    ]);
    paths
}
async fn locate(home: &Path) -> Result<PathBuf> {
    locations(home)
        .await
        .into_iter()
        .find(|path| path.is_file())
        .ok_or("未找到 Codex，请安装桌面端或 Codex CLI。")
}
const READ_ERROR: &str = "无法读取 Codex，请检查安装和登录状态。";

async fn read_rpc(home: &Path, catalog: bool) -> Result<Value> {
    let mut cmd = Command::new(locate(home).await?);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let mut process = cmd
        .current_dir(home)
        .args(["app-server", "--listen", "stdio://"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| READ_ERROR)?;
    let mut input = process.stdin.take().ok_or(READ_ERROR)?;
    let mut output = BufReader::new(process.stdout.take().ok_or(READ_ERROR)?).lines();
    let init = json!({"id":1,"method":"initialize","params":{"clientInfo":{"name":"yuke","title":"蹬了么","version":env!("CARGO_PKG_VERSION")},"capabilities":{"experimentalApi":true}}});
    let query = if catalog {
        json!({"id":2,"method":"model/list","params":{"limit":100}})
    } else {
        json!({"id":2,"method":"account/rateLimits/read","params":null})
    };
    for (id, message) in [
        (1, format!("{init}\n")),
        (2, format!("{{\"method\":\"initialized\"}}\n{query}\n")),
    ] {
        input
            .write_all(message.as_bytes())
            .await
            .map_err(|_| READ_ERROR)?;
        loop {
            let line = output
                .next_line()
                .await
                .map_err(|_| READ_ERROR)?
                .ok_or(READ_ERROR)?;
            let Ok(mut reply) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if reply["id"] != id || reply.get("method").is_some() {
                continue;
            }
            if !reply["result"].is_object() {
                return Err(READ_ERROR);
            }
            if id == 1 {
                break;
            }
            if catalog {
                return Ok(json!({"data":reply["result"]["data"].take()}));
            }
            let limits = &mut reply["result"];
            let id = limits["accountId"].as_str().unwrap_or_default();
            let digest = if id.is_empty() {
                String::new()
            } else {
                format!("{:x}", Sha256::digest(id.as_bytes()))
            };
            return Ok(
                json!({"accountDigest":digest,"rateLimits":limits["rateLimits"].take(),
                "rateLimitsByLimitId":limits["rateLimitsByLimitId"].take(),
                "ordinaryUsageAllowed":limits["ordinaryUsageAllowed"].take()}),
            );
        }
    }
    Err(READ_ERROR)
}
pub async fn read(home: &Path, catalog: bool) -> Result<Value> {
    timeout(Duration::from_secs(35), read_rpc(home, catalog))
        .await
        .map_err(|_| "同步超时，请稍后重试。")?
}

// Never accept a program, script, or free-form command line from a webview.
fn validated_args(value: &Value) -> Result<Vec<&str>> {
    let args = value.as_array().ok_or("未设置预设")?;
    let mut result = Vec::new();
    if ![2, 4, 6].contains(&args.len()) {
        return Err("预设选项错误");
    }
    let (mut model, mut speed, mut effort) = (false, false, false);
    for pair in args.chunks_exact(2) {
        let a = pair[0].as_str().unwrap_or_default();
        let b = pair[1].as_str().unwrap_or_default();
        match (a, b) {
            ("--model", m)
                if !model
                    && m.len() <= 100
                    && m.starts_with(|c: char| c.is_ascii_alphanumeric())
                    && m.bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c)) =>
            {
                model = true
            }
            ("-c", "service_tier=default" | "service_tier=fast" | "service_tier=ultrafast")
                if !speed =>
            {
                speed = true
            }
            ("-c", v)
                if !effort
                    && v.strip_prefix("model_reasoning_effort=").is_some_and(|e| {
                        matches!(
                            e,
                            "none"
                                | "minimal"
                                | "low"
                                | "medium"
                                | "high"
                                | "xhigh"
                                | "max"
                                | "ultra"
                        )
                    }) =>
            {
                effort = true
            }
            _ => return Err("不支持的预设选项"),
        }
        result.extend([a, b]);
    }
    Ok(result)
}
const LAUNCH_ERROR: &str = "无法打开预设会话，请检查工作目录和终端。";
pub async fn launch(home: &Path, dir: &Path, value: &Value) -> Result<()> {
    let args = validated_args(&value["args"])?;
    let exe = locate(home).await?;
    let folder = value["folder"].as_str().unwrap_or_default();
    let cwd = if folder.is_empty() {
        let chats = dir.join("Chats");
        fs::create_dir_all(&chats).map_err(|_| LAUNCH_ERROR)?;
        chats
    } else {
        PathBuf::from(folder)
    };
    if !cwd.is_absolute() || !cwd.is_dir() {
        return Err(LAUNCH_ERROR);
    }
    #[cfg(windows)]
    let status=powershell().env("YUKE_EXE",exe).env("YUKE_ARGS",args.join(" ")).env("YUKE_DIR",cwd)
        .arg("Start-Process -FilePath $env:YUKE_EXE -ArgumentList $env:YUKE_ARGS -WorkingDirectory $env:YUKE_DIR -ErrorAction Stop")
        .status().await;
    #[cfg(target_os = "macos")]
    let status = {
        use std::{io::Write, os::unix::fs::OpenOptionsExt, time::SystemTime};
        let quote = |p: &Path| format!("'{}'", p.to_string_lossy().replace('\'', "'\\''"));
        let stamp = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let script = dir.join(format!("蹬了么-{stamp}.command"));
        let mut file = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .mode(0o700)
            .open(&script)
            .map_err(|_| LAUNCH_ERROR)?;
        writeln!(
            file,
            "#!/bin/sh\nset -e\ncd {}\nexec {} {}",
            quote(&cwd),
            quote(&exe),
            args.join(" ")
        )
        .map_err(|_| LAUNCH_ERROR)?;
        drop(file);
        let status = Command::new("/usr/bin/open")
            .args(["-a", "Terminal"])
            .arg(&script)
            .status()
            .await;
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(60));
            let _ = fs::remove_file(script);
        });
        status
    };
    if status.map_err(|_| LAUNCH_ERROR)?.success() {
        Ok(())
    } else {
        Err(LAUNCH_ERROR)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_preset_options() {
        assert!(validated_args(&json!([
            "--model",
            "gpt-5",
            "-c",
            "model_reasoning_effort=high",
            "-c",
            "service_tier=fast"
        ]))
        .is_ok());
        for invalid in [
            json!(["--model", "a;whoami"]),
            json!(["--model", "--help"]),
            json!(["-c", "api_key=foo"]),
            json!(["-c", "service_tier=fast", "-c", "service_tier=default"]),
            json!(["--model"]),
        ] {
            assert!(validated_args(&invalid).is_err());
        }
    }
}
