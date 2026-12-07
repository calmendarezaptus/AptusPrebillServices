import axios from 'axios';

const DONATELLO = 'https://donatello.aptuslegal.app/oauth/token';

// Books rechazó el token: 401 o código 57 ("You are not authorized to perform this operation").
// Pasa cuando Donatello sirve de su caché un token que Zoho ya no acepta aunque parezca vigente.
export function isRejectedToken(error) {
    return error?.response?.status === 401 || error?.response?.data?.code === 57;
}

class AuthService {

    constructor(organizationId, { http = axios } = {}) {
        this.organizationId = organizationId;
        this.http = http;
    }

    // force: pide a Donatello un token nuevo (/f/<org>) en lugar del que tiene en caché.
    async getAccessToken(organizationId = this.organizationId, { force = false } = {}) {

        if (organizationId !== this.organizationId) {
            this.organizationId = organizationId;
            this.accessToken = null;
        }

        const config = {
            url: `${DONATELLO}/${force ? 'f/' : ''}${organizationId}`,
            method: 'get',
            maxBodyLength: Infinity,
            timeout: 30000,
            headers: {
                'Authorization': process.env.AUTH_TOKEN
            }
        };

        try {
            const response = await this.http(config);
            this.accessToken = response.data.access_token;
            return this.accessToken;
        } catch (error) {
            console.error('Error obteniendo token de organización', { status: error.response?.status ?? null, code: error.code ?? null, force });
            throw error;
        }

    }

    // Ejecuta call(token) contra Books. Si Books rechaza el token (401 o código 57), pide uno forzado
    // y repite la llamada una sola vez. Es seguro también en escrituras: Books no hizo nada con un
    // token rechazado.
    async withToken(call) {
        const token = await this.getAccessToken();
        try {
            return await call(token);
        } catch (error) {
            if (!isRejectedToken(error)) throw error;
            console.warn('Books rechazó el token; se pide uno forzado y se reintenta una vez', { organizationId: this.organizationId });
            return call(await this.getAccessToken(this.organizationId, { force: true }));
        }
    }

}

export default AuthService;
