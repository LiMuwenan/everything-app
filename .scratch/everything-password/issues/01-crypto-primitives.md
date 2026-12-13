# 01 加密原语在 Expo 上怎么落地

Type: research
Status: resolved

## Question

在 Expo SDK 58 / RN 0.88 上，Argon2id 与 AES-256-GCM 分别有哪些可用实现，性能与原生构建代价如何，选哪个组合？

## Answer

**AEAD 已由 Expo 自带。** `expo-crypto`（~58.0.9）提供 `AESEncryptionKey.generate()/import(bytes|hex|base64)`、`aesEncryptAsync`、`aesDecryptAsync`、`AESSealedData.combined()`（iv+ciphertext+tag 拼成一个字节串），AES-GCM，Expo Go 内直接可用。

**KDF 缺失，三条路：**

| 方案 | 代价 |
|---|---|
| `@noble/hashes` 纯 JS（scrypt / argon2 / pbkdf2） | 零原生依赖，Expo Go 可跑；argon2 在 JS 上比原生慢 5–10 倍，官方建议 JS 环境用 scrypt |
| 原生 argon2 模块 | 必须 dev build；`@sonnetstationsolutions/expo-argon2` 是唯一像样的（SDK 56+/RN 0.85+），其余仍是 0.x |
| `react-native-quick-crypto` | SubtleCrypto 原生实现，Argon2id + AES-GCM 一次到位；但 OpenSSL 体量大、强制 prebuild |

**选：v1 用 `@noble/hashes` 的 scrypt（N=32768, r=8, p=1, dkLen=32）派生 KEK**，KDF 标识与参数写进库头，日后换原生 Argon2id 只需重包裹 DEK。

实现注意：

- `AESSealedData.fromCombined()` 解析要显式传 `ivLength`（默认 12），Apple 端 tag 固定 16 字节。
- 加密时用 `additionalData` 做行绑定。
- 待实测：目标机型 scrypt 耗时，超过 2 秒就把 N 降到 16384。
