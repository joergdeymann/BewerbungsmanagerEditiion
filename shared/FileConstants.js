export class FileConstants {
    static MAX_UPLOAD_SIZE_MB = 10; // 10 MB
    static MAX_UPLOAD_SIZE = FileConstants.MAX_UPLOAD_SIZE_MB * 1024 * 1024; // 10 MB
    // Erlaubte Endungen beim Upload (Bewerbungsunterlagen); keine HTML-, Skript- oder Programmdateien
    static UPLOAD_EXTENSIONS = [".pdf", ".doc", ".docx", ".odt", ".rtf", ".txt", ".jpg", ".jpeg", ".png"];
}