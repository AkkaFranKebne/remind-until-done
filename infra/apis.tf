locals {
  apis = [
    "run.googleapis.com",
    "cloudtasks.googleapis.com",
    "cloudscheduler.googleapis.com",
    "secretmanager.googleapis.com",
    "artifactregistry.googleapis.com",
    "iam.googleapis.com",
    "iamcredentials.googleapis.com", # GitHub login (WIF) exchanges its token here
    "firebase.googleapis.com",
    "firebasehosting.googleapis.com",
    "identitytoolkit.googleapis.com",
    "fcm.googleapis.com",
    "fcmregistrations.googleapis.com",
    "firebaseinstallations.googleapis.com", # FCM getToken registers the browser here first
    "monitoring.googleapis.com",            # uptime check and alerts (monitoring.tf)
    "logging.googleapis.com",               # the log-based push metric
    "billingbudgets.googleapis.com",        # the budget
    "apikeys.googleapis.com",               # managing the browser key's restrictions (firebase.tf)
    "aiplatform.googleapis.com",            # Vertex AI (Gemini), rud. 2.0: the tagger from M9, the API from M10
  ]
}

resource "google_project_service" "enabled" {
  for_each           = toset(local.apis)
  service            = each.value
  disable_on_destroy = false
}
