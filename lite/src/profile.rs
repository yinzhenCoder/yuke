use serde_json::{json, Value};
use std::{fs, io::Write, path::Path};

const SAVE_ERROR: &str = "保存失败，请检查磁盘权限。";
pub fn save(dir: &Path, text: &str) -> Result<(), &'static str> {
    let state: Value = serde_json::from_str(text).map_err(|_| SAVE_ERROR)?;
    if !state["watch"].is_object() || !state["prefs"].is_object() {
        return Err(SAVE_ERROR);
    }
    fs::create_dir_all(dir).map_err(|_| SAVE_ERROR)?;
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let temp = dir.join("state.json.tmp");
    let mut f = options.open(&temp).map_err(|_| SAVE_ERROR)?;
    f.write_all(text.as_bytes())
        .and_then(|_| f.sync_all())
        .map_err(|_| SAVE_ERROR)?;
    drop(f);
    fs::rename(temp, dir.join("state.json")).map_err(|_| SAVE_ERROR)
}

// Import only once, into a separate profile. The Electron data stays untouched.
pub fn load(dir: &Path, parent: &Path) -> Result<Value, &'static str> {
    let own = dir.join("state.json");
    let from = if own.exists() {
        Some(own.clone())
    } else {
        ["蹬了么", "重置了没", "余刻"]
            .iter()
            .map(|n| parent.join(n).join("state.json"))
            .find(|f| f.is_file())
    };
    let Some(file) = from else {
        return Ok(json!({}));
    };
    let err = "配置无法读取，已保留原文件。";
    let text = fs::read_to_string(&file).map_err(|_| err)?;
    let mut state: Value = serde_json::from_str(&text).map_err(|_| err)?;
    if !state["prefs"].is_object() {
        return Err(err);
    }
    if file != own {
        state["prefs"]["login"] = json!(false);
        if !state["watch"].is_object() {
            state["watch"] = json!({});
        }
        save(dir, &state.to_string())?;
    }
    Ok(state)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn import_is_one_way() {
        let base = std::env::temp_dir().join(format!("lite-import-{}", std::process::id()));
        let old = base.join("蹬了么");
        let lite = base.join("app.yuke.quota.lite");
        let data = json!({"prefs":{"login":true},"watch":{"recent":[{"id":"first"}]}});
        save(&old, &data.to_string()).unwrap();
        let mut copy = load(&lite, &base).unwrap();
        assert_eq!(copy["prefs"]["login"], false);
        assert_eq!(copy["watch"], data["watch"]);
        copy["watch"]["recent"] = json!([]);
        save(&lite, &copy.to_string()).unwrap();
        assert_eq!(load(&lite, &base).unwrap(), copy);
        assert_eq!(load(&old, &base).unwrap(), data);
        fs::remove_dir_all(base).unwrap();
    }
}
