use laravel::container::singleton;
use laravel::model::create;
use laravel::prelude::*;
use laravel::session::Session;
use laravel::str::Uuid;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use webauthn_rs::prelude::{
    AuthenticationResult, CreationChallengeResponse, CredentialID, DiscoverableAuthentication, Passkey as Credential,
    PasskeyAuthentication, PasskeyRegistration, PublicKeyCredential, RegisterPublicKeyCredential,
    RequestChallengeResponse, Url, Webauthn, WebauthnBuilder,
};
use webauthn_rs_proto::{AuthenticatorSelectionCriteria, ResidentKeyRequirement, UserVerificationPolicy};

use crate::models::{CeremonyPurpose, Passkey, Person, WebauthnCeremony};

const CEREMONY_MINUTES: i64 = 5;

pub struct Passkeys {
    relying_party: Webauthn,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SetupAccount {
    pub grant_id: i64,
    pub community: String,
    pub name: String,
    pub email: String,
    pub user_handle: Uuid,
}

#[singleton]
async fn passkeys() -> laravel::Result<Passkeys> {
    let origin = Url::parse(&laravel::config().app.url)
        .map_err(|error| laravel::Error::msg(format!("APP_URL is not a valid URL: {error}")))?;
    let host = origin
        .host_str()
        .ok_or_else(|| laravel::Error::msg("APP_URL has no host"))?
        .to_owned();

    let relying_party = WebauthnBuilder::new(&host, &origin)
        .and_then(|builder| builder.rp_name("Ground").build())
        .map_err(|error| laravel::Error::msg(format!("APP_URL cannot be a passkey origin: {error}")))?;

    Ok(Passkeys { relying_party })
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JoinAccount {
    pub invite_id: i64,
    pub name: String,
    pub email: String,
    pub user_handle: Uuid,
}

pub struct KeyOwner {
    pub user_handle: Uuid,
    pub email: String,
    pub name: String,
    pub credentials: Vec<Credential>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Addition {
    pub person_id: i64,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Pairing {
    pub link_id: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RecoveryAccount {
    pub grant_id: i64,
    pub person_id: i64,
    pub user_handle: Uuid,
    pub email: String,
    pub name: String,
}

pub struct UsedPasskey {
    pub id: i64,
    pub result: AuthenticationResult,
}

impl Passkeys {
    pub async fn begin_setup(
        &self,
        session: &Session,
        account: &SetupAccount,
    ) -> laravel::Result<CreationChallengeResponse> {
        self.begin_registration(
            session,
            CeremonyPurpose::Setup,
            account.user_handle,
            &account.email,
            &account.name,
            None,
            account,
        )
        .await
    }

    pub async fn finish_setup(
        &self,
        session: &Session,
        response: &RegisterPublicKeyCredential,
    ) -> laravel::Result<Option<(Credential, SetupAccount)>> {
        self.finish_registration(session, CeremonyPurpose::Setup, response)
            .await
    }

    pub async fn begin_join(
        &self,
        session: &Session,
        account: &JoinAccount,
    ) -> laravel::Result<CreationChallengeResponse> {
        self.begin_registration(
            session,
            CeremonyPurpose::Invite,
            account.user_handle,
            &account.email,
            &account.name,
            None,
            account,
        )
        .await
    }

    pub async fn finish_join(
        &self,
        session: &Session,
        response: &RegisterPublicKeyCredential,
    ) -> laravel::Result<Option<(Credential, JoinAccount)>> {
        self.finish_registration(session, CeremonyPurpose::Invite, response)
            .await
    }

    pub async fn begin_addition(
        &self,
        session: &Session,
        owner: &KeyOwner,
        addition: &Addition,
    ) -> laravel::Result<CreationChallengeResponse> {
        self.begin_another(session, CeremonyPurpose::Add, owner, addition).await
    }

    pub async fn finish_addition(
        &self,
        session: &Session,
        response: &RegisterPublicKeyCredential,
    ) -> laravel::Result<Option<(Credential, Addition)>> {
        self.finish_registration(session, CeremonyPurpose::Add, response).await
    }

    pub async fn begin_pairing(
        &self,
        session: &Session,
        owner: &KeyOwner,
        pairing: &Pairing,
    ) -> laravel::Result<CreationChallengeResponse> {
        self.begin_another(session, CeremonyPurpose::Pair, owner, pairing).await
    }

    pub async fn finish_pairing(
        &self,
        session: &Session,
        response: &RegisterPublicKeyCredential,
    ) -> laravel::Result<Option<(Credential, Pairing)>> {
        self.finish_registration(session, CeremonyPurpose::Pair, response).await
    }

    pub async fn begin_recovery(
        &self,
        session: &Session,
        account: &RecoveryAccount,
    ) -> laravel::Result<CreationChallengeResponse> {
        self.begin_registration(
            session,
            CeremonyPurpose::Recovery,
            account.user_handle,
            &account.email,
            &account.name,
            None,
            account,
        )
        .await
    }

    pub async fn finish_recovery(
        &self,
        session: &Session,
        response: &RegisterPublicKeyCredential,
    ) -> laravel::Result<Option<(Credential, RecoveryAccount)>> {
        self.finish_registration(session, CeremonyPurpose::Recovery, response)
            .await
    }

    async fn begin_another(
        &self,
        session: &Session,
        purpose: CeremonyPurpose,
        owner: &KeyOwner,
        account: &impl Serialize,
    ) -> laravel::Result<CreationChallengeResponse> {
        let existing = owner
            .credentials
            .iter()
            .map(|credential| credential.cred_id().clone())
            .collect();

        self.begin_registration(
            session,
            purpose,
            owner.user_handle,
            &owner.email,
            &owner.name,
            Some(existing),
            account,
        )
        .await
    }

    #[allow(clippy::too_many_arguments)]
    async fn begin_registration(
        &self,
        session: &Session,
        purpose: CeremonyPurpose,
        user_handle: Uuid,
        email: &str,
        name: &str,
        existing: Option<Vec<CredentialID>>,
        account: &impl Serialize,
    ) -> laravel::Result<CreationChallengeResponse> {
        let (mut options, state) = self
            .relying_party
            .start_passkey_registration(user_handle, email, name, existing)
            .map_err(|error| laravel::Error::msg(format!("starting a passkey registration failed: {error}")))?;

        options.public_key.authenticator_selection = Some(AuthenticatorSelectionCriteria {
            authenticator_attachment: None,
            resident_key: Some(ResidentKeyRequirement::Required),
            require_resident_key: true,
            user_verification: UserVerificationPolicy::Required,
        });

        begin(session, purpose, &state, Some(account)).await?;

        Ok(options)
    }

    async fn finish_registration<A: DeserializeOwned>(
        &self,
        session: &Session,
        purpose: CeremonyPurpose,
        response: &RegisterPublicKeyCredential,
    ) -> laravel::Result<Option<(Credential, A)>> {
        let Some(ceremony) = take(session, purpose).await? else {
            return Ok(None);
        };
        let state: PasskeyRegistration = serde_json::from_value(ceremony.state)?;
        let Some(account) = ceremony.account else {
            return Ok(None);
        };

        match self.relying_party.finish_passkey_registration(response, &state) {
            Ok(credential) => Ok(Some((credential, serde_json::from_value(account)?))),
            Err(error) => {
                tracing::info!(%error, "a passkey registration did not verify");
                Ok(None)
            }
        }
    }

    pub async fn begin_sign_in(&self, session: &Session) -> laravel::Result<RequestChallengeResponse> {
        let (mut options, state) = self
            .relying_party
            .start_discoverable_authentication()
            .map_err(|error| laravel::Error::msg(format!("starting a passkey sign-in failed: {error}")))?;
        options.mediation = None;

        begin(session, CeremonyPurpose::SignIn, &state, None::<&()>).await?;

        Ok(options)
    }

    pub async fn finish_sign_in(
        &self,
        session: &Session,
        response: &PublicKeyCredential,
    ) -> laravel::Result<Option<(Person, UsedPasskey)>> {
        let Some(ceremony) = take(session, CeremonyPurpose::SignIn).await? else {
            return Ok(None);
        };
        let state: DiscoverableAuthentication = serde_json::from_value(ceremony.state)?;

        let Ok((user_handle, credential_id)) = self.relying_party.identify_discoverable_authentication(response) else {
            return Ok(None);
        };

        let Some(passkey) = Passkey::query()
            .with(Passkey::person.with(Person::member))
            .filter(Passkey::credential_id.eq(credential_id.to_vec()))
            .first()
            .await?
        else {
            return Ok(None);
        };
        if passkey.person.webauthn_user_handle != user_handle || passkey.person.removed_at.is_some() {
            return Ok(None);
        }

        match self
            .relying_party
            .finish_discoverable_authentication_v2(response, state, &passkey.credential.0)
        {
            Ok(result) => Ok(Some((
                (*passkey.person).clone(),
                UsedPasskey { id: passkey.id, result },
            ))),
            Err(error) => {
                tracing::info!(%error, "a passkey sign-in did not verify");
                Ok(None)
            }
        }
    }

    pub async fn begin_confirmation(
        &self,
        session: &Session,
        credentials: &[Credential],
    ) -> laravel::Result<RequestChallengeResponse> {
        let (options, state) = self
            .relying_party
            .start_passkey_authentication(credentials)
            .map_err(|error| laravel::Error::msg(format!("starting a passkey confirmation failed: {error}")))?;

        begin(session, CeremonyPurpose::Confirm, &state, None::<&()>).await?;

        Ok(options)
    }

    pub async fn finish_confirmation(
        &self,
        session: &Session,
        response: &PublicKeyCredential,
    ) -> laravel::Result<Option<AuthenticationResult>> {
        let Some(ceremony) = take(session, CeremonyPurpose::Confirm).await? else {
            return Ok(None);
        };
        let state: PasskeyAuthentication = serde_json::from_value(ceremony.state)?;

        match self.relying_party.finish_passkey_authentication(response, &state) {
            Ok(result) => Ok(Some(result)),
            Err(error) => {
                tracing::info!(%error, "a passkey confirmation did not verify");
                Ok(None)
            }
        }
    }
}

async fn begin(
    session: &Session,
    purpose: CeremonyPurpose,
    state: &impl Serialize,
    account: Option<&impl Serialize>,
) -> laravel::Result<()> {
    WebauthnCeremony::query()
        .filter(WebauthnCeremony::expires_at.lt(laravel::now()))
        .delete()
        .await?;

    let ceremony = create!(WebauthnCeremony {
        id: Uuid::new_v4(),
        purpose,
        state: serde_json::to_value(state)?,
        account: account.map(serde_json::to_value).transpose()?,
        expires_at: laravel::now() + CEREMONY_MINUTES.minutes(),
    })
    .await?;
    session.put(session_key(purpose), ceremony.id);

    Ok(())
}

async fn take(session: &Session, purpose: CeremonyPurpose) -> laravel::Result<Option<WebauthnCeremony>> {
    let Some(id) = session.pull::<Uuid>(session_key(purpose)) else {
        return Ok(None);
    };

    let live = WebauthnCeremony::id.eq(id)
        & WebauthnCeremony::purpose.eq(purpose)
        & WebauthnCeremony::expires_at.gt(laravel::now());
    let Some(ceremony) = WebauthnCeremony::query().filter(live.clone()).first().await? else {
        return Ok(None);
    };
    if WebauthnCeremony::query().filter(live).delete().await? != 1 {
        return Ok(None);
    }

    Ok(Some(ceremony))
}

pub fn session_key(purpose: CeremonyPurpose) -> &'static str {
    match purpose {
        CeremonyPurpose::Setup => "webauthn.setup",
        CeremonyPurpose::SignIn => "webauthn.sign_in",
        CeremonyPurpose::Invite => "webauthn.invite",
        CeremonyPurpose::Confirm => "webauthn.confirm",
        CeremonyPurpose::Confirmed => "webauthn.confirmed",
        CeremonyPurpose::Add => "webauthn.add",
        CeremonyPurpose::Pair => "webauthn.pair",
        CeremonyPurpose::Recovery => "webauthn.recovery",
    }
}
