//! What the server code asks of `crypto`, for a Bento on this PC (prelude.js gives it the names of
//! the web): the PIN locks (SHA-256, PBKDF2) and what was written without a connection
//! (worker/seal.ts: a secret of P-256, HKDF, AES-GCM). All of it from the RustCrypto crates.

use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use p256::elliptic_curve::sec1::{FromEncodedPoint, ToEncodedPoint};
use p256::{EncodedPoint, PublicKey, SecretKey};
use sha2::{Digest, Sha256};

pub fn random(n: usize) -> Vec<u8> {
    let mut out = vec![0u8; n];
    getrandom::fill(&mut out).expect("Windows gives no random numbers");
    out
}

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn uuid() -> String {
    let mut b = random(16);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    let h = hex(&b);
    format!("{}-{}-{}-{}-{}", &h[..8], &h[8..12], &h[12..16], &h[16..20], &h[20..])
}

pub fn sha256(data: &[u8]) -> Vec<u8> {
    Sha256::digest(data).to_vec()
}

pub fn pbkdf2(secret: &[u8], salt: &[u8], rounds: u32, len: usize) -> Vec<u8> {
    let mut out = vec![0u8; len];
    pbkdf2::pbkdf2_hmac::<Sha256>(secret, salt, rounds, &mut out);
    out
}

pub fn hkdf(secret: &[u8], salt: &[u8], info: &[u8], len: usize) -> Result<Vec<u8>, String> {
    let mut out = vec![0u8; len];
    hkdf::Hkdf::<Sha256>::new(Some(salt), secret).expand(info, &mut out).map_err(|e| e.to_string())?;
    Ok(out)
}

/// A new pair of keys: the secret one (32 bytes) and the public one (65 bytes, 04 and two halves).
pub fn new_pair() -> (Vec<u8>, Vec<u8>) {
    loop {
        // (Nearly every 32 bytes are a key.)
        if let Ok(key) = SecretKey::from_slice(&random(32)) {
            return (key.to_bytes().to_vec(), key.public_key().to_encoded_point(false).as_bytes().to_vec());
        }
    }
}

pub fn shared(secret: &[u8], public: &[u8]) -> Result<Vec<u8>, String> {
    let secret = SecretKey::from_slice(secret).map_err(|e| e.to_string())?;
    let point = EncodedPoint::from_bytes(public).map_err(|e| e.to_string())?;
    let public = Option::<PublicKey>::from(PublicKey::from_encoded_point(&point)).ok_or("no such point")?;
    Ok(p256::ecdh::diffie_hellman(secret.to_nonzero_scalar(), public.as_affine()).raw_secret_bytes().to_vec())
}

pub fn aes(open: bool, key: &[u8], iv: &[u8], data: &[u8]) -> Result<Vec<u8>, String> {
    if key.len() != 32 || iv.len() != 12 {
        return Err("a key of 32 bytes and an iv of 12".into());
    }
    let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(key));
    let nonce = Nonce::from_slice(iv);
    if open { cipher.decrypt(nonce, data) } else { cipher.encrypt(nonce, data) }.map_err(|_| "it cannot be opened".to_string())
}
