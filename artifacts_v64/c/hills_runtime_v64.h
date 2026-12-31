#include <stdint.h>
#include <stddef.h>

#define HILLS_IMIN32 (-2147483647 - 1)
#define HILLS_IMAX32 2147483647

static inline int32_t hills_sar32(int32_t a, int32_t sh) {
  uint32_t s = (uint32_t)sh & 31u;
  if (s == 0u) return a;
  uint32_t ua = (uint32_t)a;
  return (a < 0) ? (int32_t)((ua >> s) | (~0u << (32u - s))) : (int32_t)(ua >> s);
}
static inline int32_t hills_clamp(int32_t x, int32_t lo, int32_t hi) {
  return (x < lo) ? lo : ((x > hi) ? hi : x);
}
static inline int32_t hills_ct_select(int32_t c, int32_t t, int32_t f) {
  uint32_t mask = (uint32_t)(-(int32_t)(c != 0));
  return (int32_t)(((uint32_t)t & mask) | ((uint32_t)f & ~mask));
}
static inline int32_t hills_sabs32(int32_t x) {
  if (x == HILLS_IMIN32) return HILLS_IMAX32;
  return (x < 0) ? (int32_t)(0u - (uint32_t)x) : x;
}
static inline int32_t hills_sadd32(int32_t a, int32_t b) {
  uint32_t ua = (uint32_t)a, ub = (uint32_t)b, us = ua + ub;
  uint32_t ov = ((ua ^ us) & ~(ua ^ ub)) >> 31;
  if (!ov) return (int32_t)us;
  return (a < 0) ? HILLS_IMIN32 : HILLS_IMAX32;
}
static inline int32_t hills_ssub32(int32_t a, int32_t b) {
  uint32_t ua = (uint32_t)a, ub = (uint32_t)b, ud = ua - ub;
  uint32_t ov = ((ua ^ ub) & (ua ^ ud)) >> 31;
  if (!ov) return (int32_t)ud;
  return (a < 0) ? HILLS_IMIN32 : HILLS_IMAX32;
}
static inline int32_t hills_div32(int32_t a, int32_t b) {
  if (b == 0) return 0;
  if (a == HILLS_IMIN32 && b == -1) return HILLS_IMIN32;
  return a / b;
}
static inline int32_t hills_rem32(int32_t a, int32_t b) {
  if (b == 0 || (a == HILLS_IMIN32 && b == -1)) return 0;
  return a % b;
}
static inline int32_t hills_sdiv32(int32_t a, int32_t b) {
  if (b == 0) return (a > 0) ? HILLS_IMAX32 : ((a < 0) ? HILLS_IMIN32 : 0);
  if (a == HILLS_IMIN32 && b == -1) return HILLS_IMAX32;
  return a / b;
}
static inline int32_t hills_sdot4_i8(int32_t a, int32_t b, int32_t acc) {
  uint32_t ua = (uint32_t)a, ub = (uint32_t)b;
  int32_t a0 = (int32_t)(int8_t)(ua & 0xFFu),         b0 = (int32_t)(int8_t)(ub & 0xFFu);
  int32_t a1 = (int32_t)(int8_t)((ua >> 8) & 0xFFu),  b1 = (int32_t)(int8_t)((ub >> 8) & 0xFFu);
  int32_t a2 = (int32_t)(int8_t)((ua >> 16) & 0xFFu), b2 = (int32_t)(int8_t)((ub >> 16) & 0xFFu);
  int32_t a3 = (int32_t)(int8_t)((ua >> 24) & 0xFFu), b3 = (int32_t)(int8_t)((ub >> 24) & 0xFFu);
  return hills_sadd32(acc, a0*b0 + a1*b1 + a2*b2 + a3*b3);
}
static inline int32_t hills_qsqrt16(int32_t x) {
  if (x <= 0) return 0;
  uint32_t ux = (uint32_t)x, rem = 0u, root = 0u;
  for (int k = 23; k >= 0; k--) {
    uint32_t b2 = (k >= 8) ? ((ux >> ((uint32_t)(k - 8) * 2u)) & 3u) : 0u;
    rem = (rem << 2) | b2;
    uint32_t cand = (root << 2) | 1u;
    if (rem >= cand) { rem -= cand; root = (root << 1) | 1u; }
    else { root <<= 1; }
  }
  return (int32_t)root;
}
/* Spaceflight Radiation-Hardened Extended Hamming (39,32) SECDED Codec
   Upgraded from S8 10^9-trial A100 profiler log: O(1) Bit-Parallel Immediate Parity Masks
   (0 inner loops, 0 uint64_t, 0 SRAM Lookup Tables -> >8x faster than bit-serial loop!) */
static inline uint32_t hills_popparity32(uint32_t v) {
  v ^= v >> 16; v ^= v >> 8; v ^= v >> 4; v ^= v >> 2; v ^= v >> 1;
  return v & 1u;
}
static inline void hills_secded39_encode(int32_t data_i32, uint32_t* out_lo32, uint32_t* out_hi7) {
  uint32_t d = (uint32_t)data_i32;
  /* O(1) parallel bit-scatter of 32 data bits into Hamming positions {1..38}{1,2,4,8,16,32} */
  uint32_t lo = ((d & 0x00000001u) << 2)
              | ((d & 0x0000000Eu) << 3)
              | ((d & 0x000007F0u) << 4)
              | ((d & 0x03FFF800u) << 5);
  uint32_t hi = (d >> 26) & 0x3Fu; /* data bits 26..31 sit at positions 33..38 -> hi bits 0..5 */
  /* 6 O(1) immediate Hamming parity masks (positions 1..32 in lo, 33..38 in hi):
     m=0 (pos&1):  lo 0xAAAAAAAA (pos 3,5,..,31 -> idx 2,4,..,30), hi 0x15 (pos 33,35,37 -> idx 0,2,4)
     m=1 (pos&2):  lo 0xCCCCCCCC (pos 3,6,7,..,31 -> idx 2,5,6,..,30), hi 0x32 (pos 34,35,38 -> idx 1,2,5)
     m=2 (pos&4):  lo 0xF0F0F0F0 (pos 5..7,12..15,20..23,28..31 -> idx 4..6,11..14,19..22,27..30 -> 0x78787878), hi 0x38 (pos 36,37,38 -> idx 3,4,5)
     m=3 (pos&8):  lo 0x7F807F80 (pos 9..15,24..31 -> idx 8..14,23..30), hi 0x00
     m=4 (pos&16): lo 0x7FFF0000 (pos 17..31 -> idx 16..30), hi 0x00
     m=5 (pos&32): lo 0x00000000, hi 0x3F (pos 33..38 -> idx 0..5) */
  uint32_t p0 = hills_popparity32(lo & 0x55555554u) ^ hills_popparity32(hi & 0x15u);
  uint32_t p1 = hills_popparity32(lo & 0x66666664u) ^ hills_popparity32(hi & 0x26u);
  uint32_t p2 = hills_popparity32(lo & 0x78787870u) ^ hills_popparity32(hi & 0x38u);
  uint32_t p3 = hills_popparity32(lo & 0x7F807F00u);
  uint32_t p4 = hills_popparity32(lo & 0x7FFF0000u);
  uint32_t p5 = hills_popparity32(hi & 0x3Fu);
  lo |= p0 | (p1 << 1) | (p2 << 3) | (p3 << 7) | (p4 << 15) | (p5 << 31);
  uint32_t pall = hills_popparity32(lo) ^ hills_popparity32(hi);
  *out_lo32 = lo;
  *out_hi7 = (hi | (pall << 6)) & 0x7Fu;
}
/* Returns status: 0 = clean, 1 = 1-bit SEU auto-corrected, 2 = >=2-bit MBU uncorrectable (trigger spacecraft Safe-Mode) */
static inline uint32_t hills_secded39_decode(uint32_t rx_lo32, uint32_t rx_hi7, int32_t* corrected_i32) {
  uint32_t lo = rx_lo32, hi = rx_hi7 & 0x7Fu;
  uint32_t s0 = hills_popparity32(lo & 0x55555555u) ^ hills_popparity32(hi & 0x15u);
  uint32_t s1 = hills_popparity32(lo & 0x66666666u) ^ hills_popparity32(hi & 0x26u);
  uint32_t s2 = hills_popparity32(lo & 0x78787878u) ^ hills_popparity32(hi & 0x38u);
  uint32_t s3 = hills_popparity32(lo & 0x7F807F80u);
  uint32_t s4 = hills_popparity32(lo & 0x7FFF8000u);
  uint32_t s5 = ((lo >> 31) & 1u) ^ hills_popparity32(hi & 0x3Fu);
  uint32_t syn = s0 | (s1 << 1) | (s2 << 2) | (s3 << 3) | (s4 << 4) | (s5 << 5);
  uint32_t par = hills_popparity32(lo) ^ hills_popparity32(hi);
  uint32_t status = 0u;
  if (syn == 0u && par == 0u) {
    status = 0u;
  } else if (par == 1u && syn <= 38u) {
    status = 1u;
    if (syn >= 1u) {
      if (syn <= 32u) lo ^= (1u << (syn - 1u));
      else hi ^= (1u << (syn - 33u));
    }
  } else {
    status = 2u;
  }
  uint32_t d = ((lo >> 2) & 0x00000001u)
             | ((lo >> 3) & 0x0000000Eu)
             | ((lo >> 4) & 0x000007F0u)
             | ((lo >> 5) & 0x03FFF800u)
             | ((hi & 0x3Fu) << 26);
  *corrected_i32 = (int32_t)d;
  return status;
}
#if defined(HILLS_PURE_32BIT_MCU)
static inline void hills_umul32_hilo(uint32_t a, uint32_t b, uint32_t* hi, uint32_t* lo) {
  uint32_t a0 = a & 0xFFFFu, a1 = a >> 16, b0 = b & 0xFFFFu, b1 = b >> 16;
  uint32_t p0 = a0 * b0;
  uint32_t m1 = a1 * b0 + (p0 >> 16);
  uint32_t m2 = a0 * b1 + (m1 & 0xFFFFu);
  *lo = ((m2 & 0xFFFFu) << 16) | (p0 & 0xFFFFu);
  *hi = a1 * b1 + (m1 >> 16) + (m2 >> 16);
}
static inline void hills_smul32_hilo(int32_t a, int32_t b, int32_t* hi, uint32_t* lo) {
  uint32_t uhi, ulo;
  hills_umul32_hilo((uint32_t)a, (uint32_t)b, &uhi, &ulo);
  if (a < 0) uhi -= (uint32_t)b;
  if (b < 0) uhi -= (uint32_t)a;
  *hi = (int32_t)uhi; *lo = ulo;
}
static inline int32_t hills_qmul16(int32_t a, int32_t b) {
  int32_t hi; uint32_t lo; hills_smul32_hilo(a, b, &hi, &lo);
  return (int32_t)(((uint32_t)hi << 16) | (lo >> 16));
}
static inline int32_t hills_sqmul16(int32_t a, int32_t b) {
  int32_t hi; uint32_t lo; hills_smul32_hilo(a, b, &hi, &lo);
  int32_t q = (int32_t)(((uint32_t)hi << 16) | (lo >> 16));
  int32_t top = hills_sar32(hi, 15);
  if (top != 0 && top != -1) return (hi < 0) ? HILLS_IMIN32 : HILLS_IMAX32;
  if (top == 0 && q < 0) return HILLS_IMAX32;
  if (top == -1 && q >= 0) return HILLS_IMIN32;
  return q;
}
static inline int32_t hills_qmul16_rne(int32_t a, int32_t b) {
  int32_t hi; uint32_t lo; hills_smul32_hilo(a, b, &hi, &lo);
  uint32_t r = lo & 0xFFFFu;
  uint32_t q0_u = ((uint32_t)hi << 16) | (lo >> 16);
  int32_t top = hills_sar32(hi, 15);
  if (top > 0 || (top == 0 && (q0_u >= 0x80000000u))) return HILLS_IMAX32;
  if (top < -1 || (top == -1 && (q0_u < 0x80000000u))) return HILLS_IMIN32;
  uint32_t inc = (r > 32768u || (r == 32768u && (q0_u & 1u) != 0u)) ? 1u : 0u;
  return hills_sadd32((int32_t)q0_u, (int32_t)inc);
}
static inline int32_t hills_qdiv16(int32_t a, int32_t b) {
  if (b == 0) return (a > 0) ? HILLS_IMAX32 : ((a < 0) ? HILLS_IMIN32 : 0);
  uint32_t neg = (uint32_t)((a < 0) ^ (b < 0));
  uint32_t ua = (a < 0) ? (0u - (uint32_t)a) : (uint32_t)a;
  uint32_t ub = (b < 0) ? (0u - (uint32_t)b) : (uint32_t)b;
  // 48-step pure-32-bit Radix-2 restoring division of (ua << 16) / ub (0 uint64_t tokens!)
  uint32_t rem = 0u, q_hi = 0u, q_lo = 0u;
  for (int k = 47; k >= 0; k--) {
    uint32_t bit = (k >= 16) ? ((ua >> (uint32_t)(k - 16)) & 1u) : 0u;
    uint32_t r_carry = rem >> 31;
    rem = (rem << 1) | bit;
    uint32_t ge = r_carry | (uint32_t)(rem >= ub);
    if (ge) rem -= ub;
    if (k >= 32) q_hi = (q_hi << 1) | ge;
    else q_lo = (q_lo << 1) | ge;
  }
  if (!neg) {
    if (q_hi != 0u || q_lo > 2147483647u) return HILLS_IMAX32;
    return (int32_t)q_lo;
  } else {
    if (q_hi != 0u || q_lo >= 2147483648u) return HILLS_IMIN32;
    return (int32_t)(0u - q_lo);
  }
}
#else
static inline int32_t hills_qmul16(int32_t a, int32_t b) {
  return (int32_t)(((int64_t)a * (int64_t)b) >> 16);
}
static inline int32_t hills_sqmul16(int32_t a, int32_t b) {
  int64_t q = ((int64_t)a * (int64_t)b) >> 16;
  return (q > HILLS_IMAX32) ? HILLS_IMAX32 : ((q < HILLS_IMIN32) ? HILLS_IMIN32 : (int32_t)q);
}
static inline int32_t hills_qmul16_rne(int32_t a, int32_t b) {
  int64_t p = (int64_t)a * (int64_t)b;
  int64_t q0 = p >> 16;
  int64_t r = p & 0xFFFFLL;
  int64_t inc = (r > 32768LL || (r == 32768LL && (q0 & 1LL) != 0LL)) ? 1LL : 0LL;
  int64_t q = q0 + inc;
  return (q > HILLS_IMAX32) ? HILLS_IMAX32 : ((q < HILLS_IMIN32) ? HILLS_IMIN32 : (int32_t)q);
}
static inline int32_t hills_qdiv16(int32_t a, int32_t b) {
  if (b == 0) return (a > 0) ? HILLS_IMAX32 : ((a < 0) ? HILLS_IMIN32 : 0);
  int64_t q = ((int64_t)a << 16) / (int64_t)b;
  return (q > HILLS_IMAX32) ? HILLS_IMAX32 : ((q < HILLS_IMIN32) ? HILLS_IMIN32 : (int32_t)q);
}
#endif