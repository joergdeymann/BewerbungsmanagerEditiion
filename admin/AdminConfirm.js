// admin/AdminConfirm.js
/**
 * Rückfrage im Stil des Adminbereichs (statt window.confirm): <dialog class="admin-dialog"> mit Titel, Text und zwei
 * Knöpfen. Escape oder "Abbrechen" = false.
 */
export class AdminConfirm {
    static esc(value) {
        return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    /**
     * @param {{title: string, message: string|string[], confirm?: string, cancel?: string}} options
     * @returns {Promise<boolean>}
     */
    static ask({ title, message, confirm = "OK", cancel = "Abbrechen" }) {
        return new Promise(resolve => {
            const dialog = document.createElement("dialog");
            dialog.className = "admin-dialog admin-confirm";
            const paragraphs = (Array.isArray(message) ? message : [message]).map(text => `<p>${AdminConfirm.esc(text)}</p>`).join("");
            dialog.innerHTML = `
                <h2>${AdminConfirm.esc(title)}</h2>
                ${paragraphs}
                <div class="admin-dialog-actions">
                    <button type="button" class="secondary" data-answer="no">${AdminConfirm.esc(cancel)}</button>
                    <button type="button" class="primary" data-answer="yes">${AdminConfirm.esc(confirm)}</button>
                </div>`;
            let answer = false;
            dialog.querySelectorAll("[data-answer]").forEach(button => {
                button.onclick = () => {
                    answer = button.dataset.answer === "yes";
                    dialog.close();
                };
            });
            dialog.addEventListener("close", () => {
                dialog.remove();
                resolve(answer);
            });
            document.body.append(dialog);
            dialog.showModal();
            dialog.querySelector("[data-answer=yes]").focus();
        });
    }
}
