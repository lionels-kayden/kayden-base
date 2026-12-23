use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::fmt;
use std::str::FromStr;

use crate::SyncCoreError;

/// Reject remote HLC timestamps more than 5 minutes in the future to protect causal order.
pub const MAX_CLOCK_DRIFT_MS: u64 = 5 * 60 * 1000;

/// Hybrid Logical Clock timestamp encoded deterministically as:
/// `{physical_ms:013}-{logical:04}-{node_id}`
#[derive(Debug, Clone, Eq, PartialEq, Hash, Serialize, Deserialize)]
pub struct HlcTimestamp {
    pub physical_ms: u64,
    pub logical: u32,
    pub node_id: String,
}

impl HlcTimestamp {
    pub fn new(physical_ms: u64, logical: u32, node_id: impl Into<String>) -> Self {
        let raw_node = node_id.into();
        let sanitized = raw_node
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .collect::<String>();
        let node_id = if sanitized.is_empty() {
            "node".to_string()
        } else {
            sanitized
        };
        Self {
            physical_ms,
            logical,
            node_id,
        }
    }

    pub fn zero(node_id: impl Into<String>) -> Self {
        Self::new(0, 0, node_id)
    }
}

impl fmt::Display for HlcTimestamp {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "{:013}-{:04}-{}",
            self.physical_ms, self.logical, self.node_id
        )
    }
}

impl FromStr for HlcTimestamp {
    type Err = SyncCoreError;

    fn from_str(s: &str) -> Result<Self, Self::Err> {
        let mut parts = s.splitn(3, '-');
        let ms_str = parts
            .next()
            .ok_or_else(|| SyncCoreError::InvalidHlc(s.to_string()))?;
        let log_str = parts
            .next()
            .ok_or_else(|| SyncCoreError::InvalidHlc(s.to_string()))?;
        let node_id = parts
            .next()
            .ok_or_else(|| SyncCoreError::InvalidHlc(s.to_string()))?;

        if node_id.is_empty() {
            return Err(SyncCoreError::InvalidHlc(s.to_string()));
        }

        let physical_ms = ms_str
            .parse::<u64>()
            .map_err(|_| SyncCoreError::InvalidHlc(s.to_string()))?;
        let logical = log_str
            .parse::<u32>()
            .map_err(|_| SyncCoreError::InvalidHlc(s.to_string()))?;

        Ok(Self {
            physical_ms,
            logical,
            node_id: node_id.to_string(),
        })
    }
}

impl Ord for HlcTimestamp {
    fn cmp(&self, other: &Self) -> Ordering {
        self.physical_ms
            .cmp(&other.physical_ms)
            .then_with(|| self.logical.cmp(&other.logical))
            .then_with(|| self.node_id.cmp(&other.node_id))
    }
}

impl PartialOrd for HlcTimestamp {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

/// Stateful per-device Hybrid Logical Clock generator.
#[derive(Debug, Clone)]
pub struct HlcClock {
    node_id: String,
    last: HlcTimestamp,
}

impl HlcClock {
    pub fn new(node_id: impl Into<String>, initial_hlc: Option<HlcTimestamp>) -> Self {
        let node_id = node_id.into();
        let last = initial_hlc.unwrap_or_else(|| HlcTimestamp::zero(&node_id));
        Self {
            node_id: last.node_id.clone(),
            last,
        }
    }

    pub fn node_id(&self) -> &str {
        &self.node_id
    }

    pub fn current(&self) -> &HlcTimestamp {
        &self.last
    }

    /// Generate the next strictly monotonic timestamp for a local event.
    pub fn tick(&mut self, now_ms: u64) -> HlcTimestamp {
        if now_ms > self.last.physical_ms {
            self.last = HlcTimestamp::new(now_ms, 0, &self.node_id);
        } else {
            self.last = HlcTimestamp::new(
                self.last.physical_ms,
                self.last.logical.saturating_add(1),
                &self.node_id,
            );
        }
        self.last.clone()
    }

    /// Merge a remote timestamp into the local clock, ensuring causal monotonicity
    /// while rejecting timestamps excessively far in the future.
    pub fn receive(
        &mut self,
        remote: &HlcTimestamp,
        now_ms: u64,
    ) -> Result<HlcTimestamp, SyncCoreError> {
        if remote.physical_ms > now_ms.saturating_add(MAX_CLOCK_DRIFT_MS) {
            return Err(SyncCoreError::ClockDrift {
                remote_ms: remote.physical_ms,
                now_ms,
            });
        }

        let max_phys = now_ms.max(self.last.physical_ms).max(remote.physical_ms);
        let next_logical = if max_phys == self.last.physical_ms && max_phys == remote.physical_ms {
            self.last.logical.max(remote.logical).saturating_add(1)
        } else if max_phys == self.last.physical_ms {
            self.last.logical.saturating_add(1)
        } else if max_phys == remote.physical_ms {
            remote.logical.saturating_add(1)
        } else {
            0
        };

        self.last = HlcTimestamp::new(max_phys, next_logical, &self.node_id);
        Ok(self.last.clone())
    }
}
