// Saved manager profile shapes shared by the preferences API and the settings UI.
/** The manager's saved contact profile. */
export interface ManagerPreferences {
  name: string;
  email: string;
  company: string;
  role: string;
}

/** The preferences API response: the profile (null until saved) and its last update time. */
export interface PreferencesView {
  profile_ref: "manager";
  preferences: ManagerPreferences | null;
  updated_at: string | null;
  storage: "supabase";
}
