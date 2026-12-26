import assert from "node:assert/strict";

// Hanya untuk service MySQL 8 sementara. Hentikan bila database sasaran sudah berisi tabel.
export async function siapkanKosong(db,name){
  assert.match(name,/^[A-Za-z0-9_]{1,64}$/);
  assert.ok(/(^|_)(test|ci|uji)(_|$)/i.test(name),"Gunakan nama DB sementara yang jelas, seperti tracker_kpi_ci");
  const [rows]=await db.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=?",[name]);
  assert.equal(Number(rows[0].n),0,"Database uji sudah berisi tabel. Hentikan dan gunakan service CI baru.");
  await db.query("CREATE DATABASE IF NOT EXISTS `"+name+"` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci");
}
export async function cekSkema(pool,database,migrations){
  assert.equal(migrations,2);
  const [[v]]=await pool.query("SELECT VERSION() AS ver, DATABASE() AS dbname");
  assert.equal(v.dbname,database);
  assert.match(v.ver,/^8\./);
  const [indexes]=await pool.query("SELECT INDEX_NAME AS idx, GROUP_CONCAT(COLUMN_NAME ORDER BY SEQ_IN_INDEX) AS fields_list FROM information_schema.statistics WHERE TABLE_SCHEMA=? AND TABLE_NAME='fgd_d2_panel_versions' AND NON_UNIQUE=0 GROUP BY INDEX_NAME",[database]);
  assert.ok(indexes.some(r=>r.fields_list==="session_id,panel_version"),"Keunikan sesi dan versi tidak terverifikasi");
  const [[table]]=await pool.query("SELECT ENGINE AS db_engine FROM information_schema.tables WHERE TABLE_SCHEMA=? AND TABLE_NAME='fgd_d2_panel_versions'",[database]);
  assert.equal(table?.db_engine,"InnoDB");
  return {status:"PASS",mysqlVersion:v.ver,database,migrations,schemaVerified:true};
}
export async function rekamRiwayat(pool){
  const [rows]=await pool.query("SELECT t.id, t.session_id, t.theme_category, t.anonymized_quote, t.csi_dimension, s.participant_count, s.group_id FROM fgd_qualitative_themes t JOIN fgd_sessions s ON s.id=t.session_id WHERE s.id=501 ORDER BY t.id");
  assert.ok(rows.some(x=>Number(x.id)===601));
  return rows; // Bandingkan di memori, simpan hanya jumlah dan status.
}
export async function pilihAkun(pool,roles,cookies){
  assert.equal(roles.length,6);
  const users=roles.map(([u])=>u);
  assert.equal(new Set(users).size,6);
  const [rows]=await pool.execute("SELECT id,username,role FROM users WHERE username IN (?,?,?,?,?,?)",users);
  assert.equal(rows.length,6,"Harus ada enam akun uji yang sama dengan akun login");
  const map=new Map();
  for(const [name,role] of roles){
    const row=rows.find(x=>x.username===name);
    assert.ok(row && row.role===role && Number.isSafeInteger(+row.id) && +row.id>0 && cookies[role],"Identitas akun uji tidak cocok untuk "+role);
    map.set(role,Number(row.id));
  }
  assert.equal(map.size,6);assert.equal(new Set(map.values()).size,6);
  return map;
}
export async function catatTahap(d,key,run,flush){
  const keys=key==="browser"?["cardCount","noteCount","editor","ratifier","top3","finalVotes","winner","reloadOk","dirtyProtected","rawCardsMasked","sessionSwitchOk"]:["pdf","docx","xlsx"];
  d[key]={status:"FAIL"};flush();
  try{
    const result=await run();
    assert.equal(result?.status,"PASS",key+" harus dijalankan");
    const safe={status:"PASS"};
    for(const k of keys){
      assert.ok(Object.hasOwn(result,k),key+" kurang "+k);
      if(key==="browser"){safe[k]=result[k];continue}
      safe[k]={};
      for(const n of ["official","working","officialTop3","workingTop3","unexpectedSessions","rawCardsFound","semantic"]){
        assert.ok(Object.hasOwn(result[k],n),key+" "+k+" kurang "+n);safe[k][n]=result[k][n];
      }
    }
    d[key]=safe;
  }catch(e){
    if(e.code==="D2_NOT_TESTED")d[key].status="NOT TESTED";
    throw e;
  }finally{flush()}
}
