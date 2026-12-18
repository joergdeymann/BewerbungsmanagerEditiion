import { CompanyTemplate } from "../../templates/detail/CompanyTemplate.js";
import { ContactTemplate } from "../../templates/detail/ContactTemplate.js";
import { JobTemplate } from "../../templates/detail/JobTemplate.js";
import { RequirementsTemplate } from "../../templates/detail/RequirementsTemplate.js";
import { BenefitsTemplate } from "../../templates/detail/BenefitsTemplate.js";
import { SourcesTemplate } from "../../templates/detail/SourcesTemplate.js";
import { ApplicationTemplate } from "../../templates/detail/ApplicationTemplate.js";
import { CommunicationTemplate } from "../../templates/detail/CommunicationTemplate.js";

import { DetailHeaderTemplate } from "../../templates/detail/DetailHeaderTemplate.js";
import { DetailNavigationTemplate } from "../../templates/detail/DetailNavigationTemplate.js";

import { DetailNavigationEvent } from "../../events/detail/DetailNavigationEvent.js";
import { CommunicationSectionEvent } from "../../events/detail/CommunicationSectionEvent.js";
import { ContactSectionEvent } from "../../events/detail/ContactSectionEvent.js";
import { SourcesSectionEvent } from "../../events/detail/SourcesSectionEvent.js";
import { DocumentsSectionEvent } from "../../events/detail/DocumentsSectionEvent.js";
import { NotesSectionEvent } from "../../events/detail/NotesSectionEvent.js";
import { CoverLetterSectionEvent } from "../../events/detail/CoverLetterSectionEvent.js";
import { VerifyPrompt } from "../windows/VerifyPrompt.js";
import { NavigationState } from "../../core/NavigationState.js";
import { Toast } from "../windows/Toast.js";


export class DetailView {

    constructor(repository, id, skillCache) {

        this.repository = repository;
        this.id = id;
        this.skillCache = skillCache;

        this.templates = {
            company: new CompanyTemplate(),
            contact: new ContactTemplate(),
            job: new JobTemplate(),
            requirements: new RequirementsTemplate(),
            benefits: new BenefitsTemplate(),
            sources: new SourcesTemplate(),
            application: new ApplicationTemplate(),
            communication: new CommunicationTemplate()
        };

        this.headerTemplate =
            new DetailHeaderTemplate();

        this.navigationTemplate =
            new DetailNavigationTemplate();

        this.communicationEvent =
            new CommunicationSectionEvent(repository);

        this.contactEvent =
            new ContactSectionEvent(repository);

        this.sourcesEvent =
            new SourcesSectionEvent();

        this.documentsEvent =
            new DocumentsSectionEvent(repository);

        this.notesEvent =
            new NotesSectionEvent(repository);

        this.coverLetterEvent =
            new CoverLetterSectionEvent(repository);
    }


    render(root) {

        const application =
            this.repository.getById(this.id);

        if (!application) {
            location.hash = "#/";
            return;
        }

        this.navigation = new DetailNavigationEvent(
            section => this.showSection(root, application, section)
        );

        root.innerHTML =
            this.headerTemplate.render(application) +
            this.navigationTemplate.render();

        this.bindDelete(root, application);
        this.navigation.bind(root);

        const initialSection =
            NavigationState.lastDetail?.id === application.id
                ? NavigationState.lastDetail.section
                : "company";

        this.showSection(
            root,
            application,
            initialSection
        );
    }


    bindDelete(root, application) {

        const button =
            root.querySelector('[data-action="delete"]');

        if (!button) {
            return;
        }

        button.onclick = async () => {

            const verifyPrompt = new VerifyPrompt();
            const confirmed = await verifyPrompt.show(
                `${application.company?.name || "Unbenannte Firma"} – ${application.job?.title || "Keine Stelle angegeben"}`,
                "Bewerbung in den Papierkorb legen? (30 Tage wiederherstellbar)"
            );

            if (!confirmed) {
                return;
            }

            // In den Papierkorb: 30 Tage wiederherstellbar (Übersicht → Papierkorb)
            await this.repository.moveToTrash(application.id);
            Toast.show("Bewerbung in den Papierkorb gelegt - 30 Tage wiederherstellbar.", "info");
            location.hash = "#/";
        };
    }


    showSection(root, application, section) {

        const content =
            root.querySelector("#detailContent");

        content.innerHTML =
            this.getTemplate(section, application);

        this.bindSectionEvents(
            root,
            application,
            section
        );

        this.navigation.setActiveSection(root, section);

        NavigationState.setLastDetail(
            application.id,
            application.company?.name || "Bewerbung",
            section
        );
    }


    getTemplate(section, application) {

        const template =
            this.templates[section] || this.templates.company;

        if (section === "requirements" || section === "job") {
            return template.render(application, this.skillCache.getAll());
        }            

        return template.render(application);
    }


    bindSectionEvents(root, application, section) {

        if (section === "communication") {
            this.communicationEvent.bind(
                root,
                application,
                () => this.showSection(root, application, "communication")
            );
            return;
        }

        if (section === "contact") {
            this.contactEvent.bind(
                root,
                application,
                () => this.showSection(root, application, "contact")
            );
            return;
        }

        if (section === "sources") {
            this.sourcesEvent.bind(root);
            return;
        }

        if (section === "application") {
            this.documentsEvent.bind(
                root,
                application,
                () => this.showSection(root, application, "application")
            );
            this.notesEvent.bind(root, application);
            this.coverLetterEvent.bind(
                root,
                application,
                () => this.showSection(root, application, "application")
            );
        }
    }
}