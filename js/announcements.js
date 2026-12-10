import {
    createAnnouncement,
    deleteAnnouncement,
    getAnnouncements
} from "./supabase.js";

function formatTime(iso) {
    return new Date(iso).toLocaleString();
}

export async function renderAnnouncements(container, user) {
    const canPublish = user.role === "admin" || user.role === "staff";
    const draftTitle = container.querySelector("#announcementTitle")?.value || "";
    const draftBody = container.querySelector("#announcementBody")?.value || "";
    container.innerHTML = `
        ${
            canPublish
                ? `
                    <section class="portal-card">
                        <h2>Publish an Announcement</h2>
                        <p class="portal-subtitle">Your notice will be visible to all signed-in users.</p>
                        <form id="announcementForm" class="announcement-form">
                            <label for="announcementTitle">Title</label>
                            <input id="announcementTitle" name="title" type="text" minlength="3" maxlength="120" required>
                            <label for="announcementBody">Message</label>
                            <textarea id="announcementBody" name="body" minlength="3" maxlength="2000" rows="4" required></textarea>
                            <button class="btn-primary" type="submit">
                                <i class="fa-solid fa-bullhorn"></i> Publish
                            </button>
                        </form>
                        <p id="announcementStatus" class="backup-status" aria-live="polite"></p>
                    </section>
                `
                : ""
        }
        <section class="portal-card">
            <h2>Campus Announcements</h2>
            <p class="portal-subtitle">Updates from Election Staff and Administrators.</p>
            <div id="announcementList" class="announcement-list" aria-live="polite"></div>
        </section>
    `;

    const list = container.querySelector("#announcementList");
    const status = container.querySelector("#announcementStatus");

    async function refreshList() {
        const announcements = await getAnnouncements();
        list.replaceChildren();

        if (!announcements.length) {
            list.textContent = "There are no announcements yet.";
            return;
        }

        for (const announcement of announcements) {
            const item = document.createElement("article");
            item.className = "announcement-item";

            const header = document.createElement("div");
            header.className = "announcement-item-header";

            const title = document.createElement("h3");
            title.textContent = announcement.title;
            header.append(title);

            if (user.role === "admin" || announcement.createdBy === user.id) {
                const removeButton = document.createElement("button");
                removeButton.className = "btn-small";
                removeButton.type = "button";
                removeButton.textContent = "Remove";
                removeButton.addEventListener("click", async () => {
                    if (!confirm("Remove this announcement for all users?")) {
                        return;
                    }
                    removeButton.disabled = true;
                    try {
                        await deleteAnnouncement(announcement.id);
                        await refreshList();
                    } catch (error) {
                        if (status) {
                            status.textContent = error.message;
                        } else {
                            list.textContent = error.message;
                        }
                        removeButton.disabled = false;
                    }
                });
                header.append(removeButton);
            }

            const timestamp = document.createElement("time");
            timestamp.className = "announcement-timestamp";
            timestamp.dateTime = announcement.createdAt;
            timestamp.textContent = formatTime(announcement.createdAt);

            const body = document.createElement("p");
            body.textContent = announcement.body;

            item.append(header, timestamp, body);
            list.append(item);
        }
    }

    if (canPublish) {
        const form = container.querySelector("#announcementForm");
        form.elements.title.value = draftTitle;
        form.elements.body.value = draftBody;
        form.addEventListener("submit", async (event) => {
            event.preventDefault();
            const form = event.currentTarget;
            const button = form.querySelector("button[type='submit']");
            button.disabled = true;
            status.textContent = "";
            try {
                await createAnnouncement({
                    title: form.elements.title.value,
                    body: form.elements.body.value
                });
                form.reset();
                status.textContent = "Announcement published.";
                await refreshList();
            } catch (error) {
                status.textContent = error.message;
            } finally {
                button.disabled = false;
            }
        });
    }

    await refreshList();
}
