const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();
const PBKDF2_ITERATIONS = 310000;

let unlockedPrivateKey = null;

function bytesToBase64(bytes) {
    let binary = "";
    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }
    return btoa(binary);
}

function base64ToBytes(value) {
    const binary = atob(value);
    return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function deriveBundleKey(passphrase, salt) {
    const material = await crypto.subtle.importKey(
        "raw",
        textEncoder.encode(passphrase),
        "PBKDF2",
        false,
        ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
        { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
        material,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"]
    );
}

export async function generateElectionKeyPair(passphrase) {
    if (passphrase.length < 12) {
        throw new Error("Use a passphrase with at least 12 characters.");
    }

    const pair = await crypto.subtle.generateKey(
        {
            name: "RSA-OAEP",
            modulusLength: 3072,
            publicExponent: new Uint8Array([1, 0, 1]),
            hash: "SHA-256"
        },
        true,
        ["encrypt", "decrypt"]
    );
    const publicKey = await crypto.subtle.exportKey("jwk", pair.publicKey);
    const privateJwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bundleKey = await deriveBundleKey(passphrase, salt);
    const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        bundleKey,
        textEncoder.encode(JSON.stringify(privateJwk))
    );

    unlockedPrivateKey = await crypto.subtle.importKey(
        "jwk",
        privateJwk,
        { name: "RSA-OAEP", hash: "SHA-256" },
        false,
        ["decrypt"]
    );

    return {
        publicKey,
        privateKeyFile: JSON.stringify(
            {
                version: 1,
                algorithm: "PBKDF2-SHA-256/AES-256-GCM",
                iterations: PBKDF2_ITERATIONS,
                salt: bytesToBase64(salt),
                iv: bytesToBase64(iv),
                ciphertext: bytesToBase64(new Uint8Array(ciphertext))
            },
            null,
            2
        )
    };
}

export async function unlockElectionPrivateKey(fileContent, passphrase, publicKey) {
    let bundle;
    try {
        bundle = JSON.parse(fileContent);
    } catch {
        throw new Error("The private-key file is not valid JSON.");
    }

    if (
        bundle?.version !== 1 ||
        bundle?.algorithm !== "PBKDF2-SHA-256/AES-256-GCM" ||
        bundle?.iterations !== PBKDF2_ITERATIONS ||
        !bundle?.salt ||
        !bundle?.iv ||
        !bundle?.ciphertext
    ) {
        throw new Error("This is not a supported election private-key file.");
    }

    let privateJwk;
    try {
        const bundleKey = await deriveBundleKey(passphrase, base64ToBytes(bundle.salt));
        const plaintext = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: base64ToBytes(bundle.iv) },
            bundleKey,
            base64ToBytes(bundle.ciphertext)
        );
        privateJwk = JSON.parse(textDecoder.decode(plaintext));
    } catch {
        throw new Error("Could not unlock the private key. Check the passphrase and file.");
    }

    if (privateJwk.n !== publicKey.n || privateJwk.e !== publicKey.e) {
        throw new Error("This private key does not match the election's published key.");
    }

    unlockedPrivateKey = await crypto.subtle.importKey(
        "jwk",
        privateJwk,
        { name: "RSA-OAEP", hash: "SHA-256" },
        false,
        ["decrypt"]
    );
}

export function hasUnlockedElectionPrivateKey() {
    return unlockedPrivateKey !== null;
}

export function clearElectionPrivateKey() {
    unlockedPrivateKey = null;
}

export async function encryptBallot(selections, publicJwk) {
    const publicKey = await crypto.subtle.importKey(
        "jwk",
        publicJwk,
        { name: "RSA-OAEP", hash: "SHA-256" },
        false,
        ["encrypt"]
    );
    const aesKey = await crypto.subtle.generateKey(
        { name: "AES-GCM", length: 256 },
        true,
        ["encrypt", "decrypt"]
    );
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        aesKey,
        textEncoder.encode(JSON.stringify(selections))
    );
    const rawAesKey = await crypto.subtle.exportKey("raw", aesKey);
    const wrappedKey = await crypto.subtle.encrypt(
        { name: "RSA-OAEP" },
        publicKey,
        rawAesKey
    );

    return {
        algorithm: "AES-256-GCM+RSA-OAEP-SHA-256",
        iv: bytesToBase64(iv),
        wrappedKey: bytesToBase64(new Uint8Array(wrappedKey)),
        ciphertext: bytesToBase64(new Uint8Array(ciphertext))
    };
}

export async function decryptBallot(ballot) {
    if (!unlockedPrivateKey) {
        throw new Error("Unlock the election private key before tallying ballots.");
    }

    const rawAesKey = await crypto.subtle.decrypt(
        { name: "RSA-OAEP" },
        unlockedPrivateKey,
        base64ToBytes(ballot.wrappedKey)
    );
    const aesKey = await crypto.subtle.importKey(
        "raw",
        rawAesKey,
        { name: "AES-GCM" },
        false,
        ["decrypt"]
    );
    const plaintext = await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: base64ToBytes(ballot.iv) },
        aesKey,
        base64ToBytes(ballot.ciphertext)
    );
    return JSON.parse(textDecoder.decode(plaintext));
}
