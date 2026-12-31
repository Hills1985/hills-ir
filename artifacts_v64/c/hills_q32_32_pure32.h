#include <stdint.h>

typedef struct {
  int32_t hi;
  uint32_t lo;
} hills_q32_32_t;

static inline hills_q32_32_t hills_q32_32_make(int32_t hi, uint32_t lo) {
  hills_q32_32_t r;
  r.hi = hi;
  r.lo = lo;
  return r;
}

static inline int32_t hills_q32_32_lt(hills_q32_32_t a, hills_q32_32_t b) {
  int32_t res = 0;
  if (a.hi < b.hi) {
    res = 1;
  } else if ((a.hi == b.hi) && (a.lo < b.lo)) {
    res = 1;
  } else {
    res = 0;
  }
  return res;
}

static inline int32_t hills_q32_32_le(hills_q32_32_t a, hills_q32_32_t b) {
  int32_t res = 0;
  if (a.hi < b.hi) {
    res = 1;
  } else if ((a.hi == b.hi) && (a.lo <= b.lo)) {
    res = 1;
  } else {
    res = 0;
  }
  return res;
}

static inline hills_q32_32_t hills_q32_32_sadd(hills_q32_32_t a, hills_q32_32_t b) {
  hills_q32_32_t out;
  uint32_t ulo = a.lo + b.lo;
  uint32_t carry = (ulo < a.lo) ? 1U : 0U;
  uint32_t uahi = (uint32_t)a.hi;
  uint32_t ubhi = (uint32_t)b.hi;
  uint32_t uhi = uahi + ubhi + carry;
  uint32_t ov = ((uahi ^ uhi) & (~(uahi ^ ubhi))) >> 31U;
  if (ov != 0U) {
    if (a.hi < 0) {
      out.hi = (-2147483647 - 1);
      out.lo = 0U;
    } else {
      out.hi = 2147483647;
      out.lo = 0xFFFFFFFFU;
    }
  } else {
    out.hi = (int32_t)uhi;
    out.lo = ulo;
  }
  return out;
}

static inline hills_q32_32_t hills_q32_32_ssub(hills_q32_32_t a, hills_q32_32_t b) {
  hills_q32_32_t out;
  uint32_t borrow = (a.lo < b.lo) ? 1U : 0U;
  uint32_t ulo = a.lo - b.lo;
  uint32_t uahi = (uint32_t)a.hi;
  uint32_t ubhi = (uint32_t)b.hi;
  uint32_t uhi = uahi - ubhi - borrow;
  uint32_t ov = ((uahi ^ ubhi) & (uahi ^ uhi)) >> 31U;
  if (ov != 0U) {
    if (a.hi < 0) {
      out.hi = (-2147483647 - 1);
      out.lo = 0U;
    } else {
      out.hi = 2147483647;
      out.lo = 0xFFFFFFFFU;
    }
  } else {
    out.hi = (int32_t)uhi;
    out.lo = ulo;
  }
  return out;
}

/* Exact 128-bit Two's-Complement Q32.32 Multiply with 0.5-ULP Round-to-Nearest-Even & Saturation (0 uint64_t!) */
static inline hills_q32_32_t hills_q32_32_mul_rne(hills_q32_32_t a, hills_q32_32_t b) {
  hills_q32_32_t out;
  uint32_t uahi = (uint32_t)a.hi;
  uint32_t ubhi = (uint32_t)b.hi;
  uint32_t al[4];
  uint32_t bl[4];
  uint32_t r[8];
  uint32_t i = 0U;
  uint32_t j = 0U;

  al[0] = a.lo & 0xFFFFU;
  al[1] = (a.lo >> 16U) & 0xFFFFU;
  al[2] = uahi & 0xFFFFU;
  al[3] = (uahi >> 16U) & 0xFFFFU;

  bl[0] = b.lo & 0xFFFFU;
  bl[1] = (b.lo >> 16U) & 0xFFFFU;
  bl[2] = ubhi & 0xFFFFU;
  bl[3] = (ubhi >> 16U) & 0xFFFFU;

  for (i = 0U; i < 8U; i++) {
    r[i] = 0U;
  }
  for (i = 0U; i < 4U; i++) {
    uint32_t carry = 0U;
    for (j = 0U; j < 4U; j++) {
      /* Max value: 65535 + 65535*65535 + 65535 = 4294967295 = UINT32_MAX (0 overflow!) */
      uint32_t t = r[i + j] + (al[i] * bl[j]) + carry;
      r[i + j] = t & 0xFFFFU;
      carry = t >> 16U;
    }
    r[i + 4U] = carry;
  }

  /* Two's-complement signed correction on upper 64 bits r[4..7] */
  if (a.hi < 0) {
    uint32_t brw = 0U;
    for (j = 0U; j < 4U; j++) {
      uint32_t sub = bl[j] + brw;
      brw = (r[4U + j] < sub) ? 1U : 0U;
      r[4U + j] = (r[4U + j] - sub) & 0xFFFFU;
    }
  }
  if (b.hi < 0) {
    uint32_t brw = 0U;
    for (j = 0U; j < 4U; j++) {
      uint32_t sub = al[j] + brw;
      brw = (r[4U + j] < sub) ? 1U : 0U;
      r[4U + j] = (r[4U + j] - sub) & 0xFFFFU;
    }
  }

  {
    uint32_t frac32 = r[0] | (r[1] << 16U);
    uint32_t q_lo = r[2] | (r[3] << 16U);
    uint32_t q_hi = r[4] | (r[5] << 16U);
    uint32_t ov_u = r[6] | (r[7] << 16U);
    uint32_t inc = ((frac32 > 0x80000000U) || ((frac32 == 0x80000000U) && ((q_lo & 1U) != 0U))) ? 1U : 0U;

    uint32_t q_lo_r = q_lo + inc;
    uint32_t c1 = (q_lo_r < q_lo) ? 1U : 0U;
    uint32_t q_hi_r = q_hi + c1;
    uint32_t c2 = (q_hi_r < q_hi) ? 1U : 0U;
    uint32_t ov_r = ov_u + c2;
    int32_t ov_u_s = (int32_t)ov_u;
    uint32_t q_sign_ext = ((q_hi_r & 0x80000000U) != 0U) ? 0xFFFFFFFFU : 0U;

    if ((ov_u == 0x7FFFFFFFU) && (c2 != 0U)) {
      out.hi = 2147483647;
      out.lo = 0xFFFFFFFFU;
    } else if (ov_r != q_sign_ext) {
      if (ov_u_s < 0) {
        out.hi = (-2147483647 - 1);
        out.lo = 0U;
      } else {
        out.hi = 2147483647;
        out.lo = 0xFFFFFFFFU;
      }
    } else {
      out.hi = (int32_t)q_hi_r;
      out.lo = q_lo_r;
    }
  }
  return out;
}