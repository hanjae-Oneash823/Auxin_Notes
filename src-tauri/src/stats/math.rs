// Numeric building blocks for the `analyze` tool's methods (stats/mod.rs). Pure, no I/O.

/// Linear-interpolated quantile (type 7, as R and NumPy default) of an unsorted slice.
pub fn quantile(values: &[f64], q: f64) -> f64 {
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    quantile_sorted(&sorted, q)
}

pub fn quantile_sorted(sorted: &[f64], q: f64) -> f64 {
    if sorted.is_empty() { return f64::NAN; }
    let position = q.clamp(0.0, 1.0) * (sorted.len() - 1) as f64;
    let (low, high) = (position.floor() as usize, position.ceil() as usize);
    sorted[low] + (sorted[high] - sorted[low]) * (position - low as f64)
}

pub fn median(values: &[f64]) -> f64 { quantile(values, 0.5) }

pub fn mean(values: &[f64]) -> f64 { values.iter().sum::<f64>() / values.len() as f64 }

/// Sample standard deviation (n − 1).
pub fn std_dev(values: &[f64]) -> f64 {
    if values.len() < 2 { return 0.0; }
    let m = mean(values);
    (values.iter().map(|v| (v - m).powi(2)).sum::<f64>() / (values.len() - 1) as f64).sqrt()
}

/// Median absolute deviation from the median (unscaled).
pub fn mad(values: &[f64]) -> f64 {
    let m = median(values);
    median(&values.iter().map(|v| (v - m).abs()).collect::<Vec<_>>())
}

/// Ranks starting at 1, ties sharing their average rank.
pub fn ranks(values: &[f64]) -> Vec<f64> {
    let mut order: Vec<usize> = (0..values.len()).collect();
    order.sort_by(|&a, &b| values[a].total_cmp(&values[b]));
    let mut result = vec![0.0; values.len()];
    let mut start = 0;
    while start < order.len() {
        let mut end = start;
        while end + 1 < order.len() && values[order[end + 1]] == values[order[start]] { end += 1; }
        let average = (start + end) as f64 / 2.0 + 1.0;
        for &index in &order[start..=end] { result[index] = average; }
        start = end + 1;
    }
    result
}

/// Sizes of each run of equal values (for tie corrections).
fn tie_groups(values: &[f64]) -> Vec<f64> {
    let mut sorted = values.to_vec();
    sorted.sort_by(f64::total_cmp);
    let mut groups = Vec::new();
    let mut start = 0;
    while start < sorted.len() {
        let mut end = start;
        while end + 1 < sorted.len() && sorted[end + 1] == sorted[start] { end += 1; }
        if end > start { groups.push((end - start + 1) as f64); }
        start = end + 1;
    }
    groups
}

pub fn pearson(x: &[f64], y: &[f64]) -> f64 {
    let (mx, my) = (mean(x), mean(y));
    let (mut sxy, mut sxx, mut syy) = (0.0, 0.0, 0.0);
    for (a, b) in x.iter().zip(y) {
        sxy += (a - mx) * (b - my);
        sxx += (a - mx).powi(2);
        syy += (b - my).powi(2);
    }
    if sxx == 0.0 || syy == 0.0 { 0.0 } else { sxy / (sxx * syy).sqrt() }
}

pub fn spearman(x: &[f64], y: &[f64]) -> f64 { pearson(&ranks(x), &ranks(y)) }

/// Least-squares line: (slope, intercept).
pub fn least_squares(x: &[f64], y: &[f64]) -> (f64, f64) {
    let (mx, my) = (mean(x), mean(y));
    let sxx: f64 = x.iter().map(|a| (a - mx).powi(2)).sum();
    if sxx == 0.0 { return (0.0, my); }
    let slope = x.iter().zip(y).map(|(a, b)| (a - mx) * (b - my)).sum::<f64>() / sxx;
    (slope, my - slope * mx)
}

/// Theil–Sen slope: the median of all pairwise slopes, robust to outliers.
pub fn theil_sen(x: &[f64], y: &[f64]) -> f64 {
    let mut slopes = Vec::with_capacity(x.len() * x.len() / 2);
    for i in 0..x.len() {
        for j in i + 1..x.len() {
            if x[j] != x[i] { slopes.push((y[j] - y[i]) / (x[j] - x[i])); }
        }
    }
    if slopes.is_empty() { 0.0 } else { median(&slopes) }
}

/// Mann–Kendall trend test on a series in order: (S, two-sided p), ties corrected.
pub fn mann_kendall(values: &[f64]) -> (f64, f64) {
    let n = values.len() as f64;
    let mut s = 0.0;
    for i in 0..values.len() {
        for j in i + 1..values.len() {
            if values[j] != values[i] { s += (values[j] - values[i]).signum(); }
        }
    }
    let ties: f64 = tie_groups(values).iter().map(|t| t * (t - 1.0) * (2.0 * t + 5.0)).sum();
    let variance = (n * (n - 1.0) * (2.0 * n + 5.0) - ties) / 18.0;
    if variance <= 0.0 { return (s, 1.0); }
    let z = if s > 0.0 { (s - 1.0) / variance.sqrt() } else if s < 0.0 { (s + 1.0) / variance.sqrt() } else { 0.0 };
    (s, two_sided_p(z))
}

/// Mann–Whitney U test for two samples: (U of the first, two-sided p), normal approximation, ties corrected.
pub fn mann_whitney(a: &[f64], b: &[f64]) -> (f64, f64) {
    let all: Vec<f64> = a.iter().chain(b).copied().collect();
    let rank = ranks(&all);
    let (na, nb) = (a.len() as f64, b.len() as f64);
    let u = rank[..a.len()].iter().sum::<f64>() - na * (na + 1.0) / 2.0;
    let n = na + nb;
    let ties: f64 = tie_groups(&all).iter().map(|t| t.powi(3) - t).sum();
    let variance = na * nb / 12.0 * ((n + 1.0) - ties / (n * (n - 1.0)));
    if variance <= 0.0 { return (u, 1.0); }
    (u, two_sided_p((u - na * nb / 2.0) / variance.sqrt()))
}

/// Standard normal CDF (Abramowitz & Stegun 7.1.26, error < 1.5e-7).
pub fn normal_cdf(z: f64) -> f64 {
    let x = z.abs() / std::f64::consts::SQRT_2;
    let t = 1.0 / (1.0 + 0.327_591_1 * x);
    let poly = t * (0.254_829_592 + t * (-0.284_496_736 + t * (1.421_413_741 + t * (-1.453_152_027 + t * 1.061_405_429))));
    let erf = 1.0 - poly * (-x * x).exp();
    if z >= 0.0 { 0.5 * (1.0 + erf) } else { 0.5 * (1.0 - erf) }
}

pub fn two_sided_p(z: f64) -> f64 { (2.0 * (1.0 - normal_cdf(z.abs()))).clamp(0.0, 1.0) }

/// 95% interval for a rank correlation (Fisher z, Bonett–Wright variance 1.06 / (n − 3)) and its p.
pub fn correlation_interval(r: f64, n: usize) -> Option<(f64, f64, f64)> {
    if n < 4 { return None; }
    let r = r.clamp(-0.999_999, 0.999_999);
    let se = (1.06 / (n as f64 - 3.0)).sqrt();
    let z = r.atanh();
    Some(((z - 1.96 * se).tanh(), (z + 1.96 * se).tanh(), two_sided_p(z / se)))
}

/// xorshift64*: a small seeded generator, so the same data always gives the same interval.
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self { Rng(seed.max(1)) }
    pub fn next_u64(&mut self) -> u64 {
        self.0 ^= self.0 >> 12;
        self.0 ^= self.0 << 25;
        self.0 ^= self.0 >> 27;
        self.0.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    pub fn below(&mut self, n: usize) -> usize { (self.next_u64() % n as u64) as usize }
}

pub const BOOTSTRAP_RUNS: usize = 2000;
const SEED: u64 = 0x5EED_A0C1;

fn resampled_median(values: &[f64], rng: &mut Rng) -> f64 {
    median(&(0..values.len()).map(|_| values[rng.below(values.len())]).collect::<Vec<_>>())
}

/// Percentile bootstrap 95% interval of the median.
pub fn bootstrap_median(values: &[f64]) -> (f64, f64) {
    let mut rng = Rng::new(SEED ^ values.len() as u64);
    let mut medians: Vec<f64> = (0..BOOTSTRAP_RUNS).map(|_| resampled_median(values, &mut rng)).collect();
    medians.sort_by(f64::total_cmp);
    (quantile_sorted(&medians, 0.025), quantile_sorted(&medians, 0.975))
}

/// Percentile bootstrap 95% interval of median(a) − median(b).
pub fn bootstrap_median_difference(a: &[f64], b: &[f64]) -> (f64, f64) {
    let mut rng = Rng::new(SEED ^ (a.len() * 31 + b.len()) as u64);
    let mut differences: Vec<f64> = (0..BOOTSTRAP_RUNS).map(|_| resampled_median(a, &mut rng) - resampled_median(b, &mut rng)).collect();
    differences.sort_by(f64::total_cmp);
    (quantile_sorted(&differences, 0.025), quantile_sorted(&differences, 0.975))
}

/// Day number of a `YYYY-MM-DD…` label (days since 1970-01-01), or None.
pub fn day_number(label: &str) -> Option<i64> {
    let date = label.get(..10)?;
    let bytes = date.as_bytes();
    if bytes[4] != b'-' || bytes[7] != b'-' { return None; }
    let (y, m, d): (i64, i64, i64) = (date[..4].parse().ok()?, date[5..7].parse().ok()?, date[8..].parse().ok()?);
    if !(1..=12).contains(&m) || !(1..=31).contains(&d) { return None; }
    // Howard Hinnant's days_from_civil.
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (m + if m > 2 { -3 } else { 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146_097 + doe - 719_468)
}

/// `YYYY-MM-DD` for a day number.
pub fn date_label(day: i64) -> String {
    let z = day + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(a: f64, b: f64, tolerance: f64) { assert!((a - b).abs() < tolerance, "{a} vs {b}"); }

    #[test]
    fn quantiles_interpolate_like_numpy() {
        close(quantile(&[1.0, 2.0, 3.0, 4.0], 0.25), 1.75, 1e-12);
        close(median(&[5.0, 1.0, 3.0]), 3.0, 1e-12);
        close(mad(&[1.0, 1.0, 2.0, 2.0, 4.0, 6.0, 9.0]), 1.0, 1e-12);
        close(std_dev(&[2.0, 4.0, 4.0, 4.0, 5.0, 5.0, 7.0, 9.0]), 2.138_089_935, 1e-6);
    }

    #[test]
    fn ties_share_average_ranks() {
        assert_eq!(ranks(&[10.0, 20.0, 10.0, 30.0]), vec![1.5, 3.0, 1.5, 4.0]);
    }

    #[test]
    fn correlations_match_known_values() {
        close(spearman(&[1.0, 2.0, 3.0, 4.0, 5.0], &[2.0, 4.0, 9.0, 16.0, 30.0]), 1.0, 1e-12);
        close(pearson(&[1.0, 2.0, 3.0], &[3.0, 2.0, 1.0]), -1.0, 1e-12);
        let (slope, intercept) = least_squares(&[0.0, 1.0, 2.0], &[1.0, 3.0, 5.0]);
        close(slope, 2.0, 1e-12);
        close(intercept, 1.0, 1e-12);
    }

    #[test]
    fn theil_sen_ignores_one_wild_point() {
        let x = [0.0, 1.0, 2.0, 3.0, 4.0, 5.0];
        close(theil_sen(&x, &[0.0, 1.0, 2.0, 100.0, 4.0, 5.0]), 1.0, 1e-12);
    }

    #[test]
    fn mann_kendall_flags_a_steady_rise_and_not_noise() {
        let rising: Vec<f64> = (0..20).map(f64::from).collect();
        assert!(mann_kendall(&rising).1 < 0.001);
        assert!(mann_kendall(&[3.0, 1.0, 4.0, 1.0, 5.0, 2.0, 6.0, 1.0, 3.0, 2.0]).1 > 0.1);
    }

    #[test]
    fn mann_whitney_separates_shifted_groups() {
        let a: Vec<f64> = (0..15).map(|i| f64::from(i) + 20.0).collect();
        let b: Vec<f64> = (0..15).map(f64::from).collect();
        assert!(mann_whitney(&a, &b).1 < 0.001);
        assert!(mann_whitney(&b, &b).1 > 0.9);
    }

    #[test]
    fn normal_cdf_hits_textbook_points() {
        close(normal_cdf(0.0), 0.5, 1e-7);
        close(normal_cdf(1.96), 0.975, 1e-4);
        close(two_sided_p(1.96), 0.05, 1e-3);
    }

    #[test]
    fn bootstrap_interval_brackets_the_median_and_repeats() {
        let values: Vec<f64> = (1..=41).map(f64::from).collect();
        let (low, high) = bootstrap_median(&values);
        assert!(low < 21.0 && high > 21.0);
        assert_eq!(bootstrap_median(&values), (low, high));
        let (dl, dh) = bootstrap_median_difference(&values, &values);
        assert!(dl < 0.0 && dh > 0.0);
    }

    #[test]
    fn correlation_interval_contains_the_estimate() {
        let (low, high, p) = correlation_interval(0.5, 30).unwrap();
        assert!(low < 0.5 && high > 0.5 && p < 0.01);
        assert!(correlation_interval(0.5, 3).is_none());
    }

    #[test]
    fn dates_round_trip() {
        assert_eq!(day_number("1970-01-01"), Some(0));
        assert_eq!(day_number("2026-12-13T09:00"), day_number("2026-12-13"));
        assert_eq!(date_label(day_number("2024-02-29").unwrap()), "2024-02-29");
        assert_eq!(day_number("Monday"), None);
    }
}
