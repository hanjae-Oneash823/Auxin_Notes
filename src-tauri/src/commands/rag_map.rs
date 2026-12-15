//! Data for the vector map (src/rag/VectorMapPanel.tsx): every chunk with its
//! cached 3D coordinates, the raw vectors for the UMAP projection (which runs
//! in a web worker), and saving the projected coordinates back.

use super::rag::{pool_for, RagState};
use super::rag_search::{from_blob, normalize};
use serde::Serialize;
use sqlx::Row;
use tauri::ipc::Response;
use tauri::State;

/// Characters of chunk text sent for the hover preview.
const PREVIEW_CHARS: usize = 240;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapPoint {
    id: i64,
    source_path: String,
    source_kind: String,
    locator: String,
    preview: String,
    /// `None` until the map is (re)computed after this chunk was indexed.
    position: Option<[f32; 3]>,
}

/// Every chunk, ordered by file then position in the file.
#[tauri::command]
pub async fn rag_map_points(state: State<'_, RagState>, vault_root: String) -> Result<Vec<MapPoint>, String> {
    let pool = pool_for(&state, &vault_root).await?;
    let rows = sqlx::query(
        "SELECT id, source_path, source_kind, locator, text, map_x, map_y, map_z FROM chunks ORDER BY source_path, ord",
    )
    .fetch_all(&pool)
    .await
    .map_err(|e| e.to_string())?;
    Ok(rows
        .into_iter()
        .map(|row| {
            let text: String = row.get("text");
            let coords: [Option<f64>; 3] = [row.get("map_x"), row.get("map_y"), row.get("map_z")];
            let position = match coords {
                [Some(x), Some(y), Some(z)] => Some([x as f32, y as f32, z as f32]),
                _ => None,
            };
            MapPoint {
                id: row.get("id"),
                source_path: row.get("source_path"),
                source_kind: row.get("source_kind"),
                locator: row.get("locator"),
                preview: text.chars().take(PREVIEW_CHARS).collect(),
                position,
            }
        })
        .collect())
}

/// Packs ids and unit-length vectors as one little-endian buffer:
/// `[n: u32][dims: u32][ids: n × i64][vectors: n × dims × f32]`.
fn pack_vectors(entries: &[(i64, Vec<f32>)]) -> Vec<u8> {
    let dims = entries.first().map_or(0, |(_, vector)| vector.len());
    let mut bytes = Vec::with_capacity(8 + entries.len() * (8 + dims * 4));
    bytes.extend_from_slice(&(entries.len() as u32).to_le_bytes());
    bytes.extend_from_slice(&(dims as u32).to_le_bytes());
    for (id, _) in entries {
        bytes.extend_from_slice(&id.to_le_bytes());
    }
    for (_, vector) in entries {
        for value in vector {
            bytes.extend_from_slice(&value.to_le_bytes());
        }
    }
    bytes
}

/// All vectors as raw bytes (JSON would be ~10× larger for a big vault).
#[tauri::command]
pub async fn rag_map_vectors(state: State<'_, RagState>, vault_root: String) -> Result<Response, String> {
    let pool = pool_for(&state, &vault_root).await?;
    let rows = sqlx::query("SELECT id, embedding FROM chunks ORDER BY id")
        .fetch_all(&pool)
        .await
        .map_err(|e| e.to_string())?;
    let entries: Vec<(i64, Vec<f32>)> = rows
        .into_iter()
        .map(|row| (row.get("id"), normalize(from_blob(row.get::<Vec<u8>, _>("embedding").as_slice()))))
        .collect();
    Ok(Response::new(pack_vectors(&entries)))
}

/// Stores projected coordinates: `positions` holds x, y, z for each id in turn.
#[tauri::command]
pub async fn rag_map_save(
    state: State<'_, RagState>,
    vault_root: String,
    ids: Vec<i64>,
    positions: Vec<f32>,
) -> Result<(), String> {
    if positions.len() != ids.len() * 3 {
        return Err(format!("{} ids but {} coordinates", ids.len(), positions.len()));
    }
    let pool = pool_for(&state, &vault_root).await?;
    let mut tx = pool.begin().await.map_err(|e| e.to_string())?;
    for (id, xyz) in ids.iter().zip(positions.chunks_exact(3)) {
        sqlx::query("UPDATE chunks SET map_x = ?, map_y = ?, map_z = ? WHERE id = ?")
            .bind(xyz[0])
            .bind(xyz[1])
            .bind(xyz[2])
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
    }
    tx.commit().await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn packed_vectors_have_header_ids_then_values() {
        let bytes = pack_vectors(&[(7, vec![1.0, 0.5]), (9, vec![-1.0, 0.0])]);
        assert_eq!(bytes.len(), 8 + 2 * 8 + 4 * 4);
        assert_eq!(u32::from_le_bytes(bytes[0..4].try_into().unwrap()), 2);
        assert_eq!(u32::from_le_bytes(bytes[4..8].try_into().unwrap()), 2);
        assert_eq!(i64::from_le_bytes(bytes[8..16].try_into().unwrap()), 7);
        assert_eq!(i64::from_le_bytes(bytes[16..24].try_into().unwrap()), 9);
        assert_eq!(f32::from_le_bytes(bytes[28..32].try_into().unwrap()), 0.5);
        assert_eq!(f32::from_le_bytes(bytes[32..36].try_into().unwrap()), -1.0);
    }

    #[test]
    fn empty_index_packs_to_a_zero_header() {
        assert_eq!(pack_vectors(&[]), vec![0; 8]);
    }
}
