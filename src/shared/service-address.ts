// The access service that the extension asks. Both values are public: the key only says which project is meant,
// and the functions of the service decide what a caller gets. Never put a secret key here.

export interface ServiceAddress {
  url: string;
  publishableKey: string;
}

/** Null until the service for real users is ready: then the extension asks nothing, records nothing and allows everything. */
export const SERVICE_ADDRESS: ServiceAddress | null = null;
