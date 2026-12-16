-- Trigger MySQL agar audit_logs bersifat append-only (menolak UPDATE dan DELETE).
-- Catatan: Memerlukan hak istimewa TRIGGER / SUPER pada MySQL; jalankan manual oleh pemilik.
-- Status penerapan: BELUM DITERAPKAN (jalankan manual).

DELIMITER $$

CREATE TRIGGER trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'audit_logs bersifat append-only dan tidak dapat diubah.';
END$$

CREATE TRIGGER trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
FOR EACH ROW
BEGIN
  SIGNAL SQLSTATE '45000'
    SET MESSAGE_TEXT = 'audit_logs bersifat append-only dan tidak dapat dihapus.';
END$$

DELIMITER ;
