# Security Specification — Pixel Quest: Realm Adventures

## 1. Data Invariants

1. **Owner-Only PII Isolation + Designated GM/Dev Read Access (`/users/{userId}`)**:
   - A `UserProfile` document can only be created or updated by the authenticated, email-verified user whose `request.auth.uid == userId`.
   - `get` access is restricted strictly to the document owner (`isOwner(userId)`) or the designated, email-verified GM/Dev account (`ffsmilepay53@gmail.com` only).
   - `list` queries on `/users` are strictly restricted to the verified GM/Dev account (`isGmDev()`), preventing user enumeration or email scraping by any other user.
   - `uid`, `email`, and `createdAt` are immutable after creation; `email` must match `request.auth.token.email`.
2. **Owner-Only Save State + Designated GM/Dev Read Access (`/saves/{userId}`)**:
   - A `PlayerSave` document can only be created or updated by the authenticated, email-verified user whose `request.auth.uid == userId`.
   - `get` access is restricted strictly to the document owner (`isOwner(userId)`) or the verified GM/Dev account (`ffsmilepay53@gmail.com` only).
   - `list` queries on `/saves` are strictly restricted to `isGmDev()`.
   - `uid` and `createdAt` are immutable; `updatedAt` must equal `request.time`.
   - Bounded arrays (`inventory.size() <= 40`, `dailyClaimedDays.size() <= 7`, `eventClaimedIds.size() <= 10`), bounded strings, and strict key allowlists (`hasOnly`) prevent shadow fields and Denial-of-Wallet resource exhaustion.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)

1. **Unauthenticated read/write** to `/users/uid1` or `/saves/uid1` (`request.auth == null`).
2. **Cross-user profile read** (`uid2` calling `get` on `/users/uid1` when `uid2` is not verified `ffsmilepay53@gmail.com`).
3. **Collection list scraping** (any non-GM user or unverified `ffsmilepay53@gmail.com` calling `list` on `/users` or `/saves`).
4. **Unverified email write** (`request.auth.token.email_verified == false`) creating `/users/uid1`.
5. **Identity spoofing on create** (`uid1` creating `/users/uid1` with `uid: "uid2"` or spoofed `email`).
6. **Shadow / Ghost field injection** (`isAdmin: true`, `isGm: true`, or `role: "gm"` added to `/users/uid1` or `/saves/uid1`).
7. **Timestamp spoofing** (`createdAt` or `updatedAt` set to a client-chosen timestamp instead of `request.time`).
8. **Immutable field mutation** (updating `uid`, `email`, or `createdAt` on `/users/uid1`, or `uid`/`createdAt` on `/saves/uid1`).
9. **Path ID poisoning** (document ID exceeding 128 chars or containing invalid characters such as `uid$bad`).
10. **Invalid mapId enum** on `/saves/uid1` (`mapId: "hacked_map"`).
11. **Array / string DoS overflow** (`inventory` with > 40 entries or `displayName` > 40 chars).
12. **Negative/corrupted stats** (`lv: 0`, `coin: -50`, or `equipped` missing required keys / adding extra keys).
