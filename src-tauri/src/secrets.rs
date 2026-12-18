//! Access tokens for the exports (#75–#77), kept in the system's credential
//! store: the keychain on macOS, the Credential Manager on Windows, the Secret
//! Service on Linux. Never in settings.json or the repository. The frontend
//! can store, check and remove a token, but never read it back: Rust reads it
//! itself for every request.

use serde::Serialize;

const SERVICE: &str = "com.martin-gude.wortlaut";

/// Services with tokens; an account is `<service>:<connection id>`, so
/// several Notion workspaces ("Kunde 1", "Kunde 2") each keep their own.
pub const SERVICES: [&str; 2] = ["notion", "confluence"];

fn valid_account(account: &str) -> bool {
    account.split_once(':').is_some_and(|(service, id)| {
        SERVICES.contains(&service)
            && (1..=40).contains(&id.len())
            && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    })
}

#[derive(Debug, thiserror::Error, Serialize, PartialEq)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum SecretError {
    #[error("unknown account {0}")]
    UnknownAccount(String),
    #[error("no token stored")]
    Missing,
    #[error("credential store: {0}")]
    Store(String),
}

fn entry(account: &str) -> Result<keyring::Entry, SecretError> {
    if !valid_account(account) {
        return Err(SecretError::UnknownAccount(account.to_string()));
    }
    keyring::Entry::new(SERVICE, account).map_err(|e| SecretError::Store(e.to_string()))
}

pub fn set(account: &str, token: &str) -> Result<(), SecretError> {
    let token = token.trim();
    if token.is_empty() {
        return delete(account);
    }
    entry(account)?
        .set_password(token)
        .map_err(|e| SecretError::Store(e.to_string()))
}

pub fn get(account: &str) -> Result<String, SecretError> {
    match entry(account)?.get_password() {
        Ok(token) => Ok(token),
        Err(keyring::Error::NoEntry) => Err(SecretError::Missing),
        Err(e) => Err(SecretError::Store(e.to_string())),
    }
}

pub fn exists(account: &str) -> Result<bool, SecretError> {
    match get(account) {
        Ok(_) => Ok(true),
        Err(SecretError::Missing) => Ok(false),
        Err(e) => Err(e),
    }
}

pub fn delete(account: &str) -> Result<(), SecretError> {
    match entry(account)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(SecretError::Store(e.to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_accounts() {
        assert_eq!(
            get("github:x").unwrap_err(),
            SecretError::UnknownAccount("github:x".into())
        );
        assert!(valid_account("notion:kunde-1"));
        assert!(valid_account("confluence:3f2a"));
        for bad in ["notion", "notion:", "notion:Kunde", "notion:a/b", "notion:a:b"] {
            assert!(!valid_account(bad), "{bad}");
        }
    }

    /// Touches the real keychain: `cargo test -- --ignored keeps_a_token`.
    #[test]
    #[ignore]
    fn keeps_a_token() {
        set("notion:test", "test-token").unwrap();
        assert!(exists("notion:test").unwrap());
        assert_eq!(get("notion:test").unwrap(), "test-token");
        delete("notion:test").unwrap();
        assert!(!exists("notion:test").unwrap());
        delete("notion:test").unwrap();
    }
}
