/**
 * How good a passphrase looks, 0 to 3: too short (under the service's 12), weak, fair, strong. Words count most:
 * four or more random words, as the setup screen asks. A guide for the operator, not a rule the service keeps.
 */
export function strength(passphrase: string): 0 | 1 | 2 | 3 {
    if (passphrase.length < 12) return 0
    if (new Set(passphrase).size < 6) return 1
    const words = passphrase.split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3).length
    if (words >= 4 && passphrase.length >= 20) return 3
    if (words >= 3 || passphrase.length >= 16) return 2
    return 1
}
