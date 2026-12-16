// The public MediaFusion on ElfHosted, without a debrid service and with
// Portuguese first. The path is the configuration MediaFusion encoded for
// `{"language_sorting":["Portuguese","English"]}`: it holds no key.
import { stremioAddon } from './stremio'

export default stremioAddon(
  'mediafusion',
  'https://mediafusion.elfhosted.com/D-YgEwd1-Az2hCVNckLqwMqrsgU5KQuB5q9K4CjYJ9RkQnRug2cjubWdxkrbl-2MHdUc-p0nbx0Z1uJZB3fAYq7RVUJFZQaRWdirozDHxJ9os/',
)
