"""Run interactively on the host. No provider credentials enter the CI or site build."""
import getpass
import json
import os
from pathlib import Path
import sys
import tempfile
from urllib.request import Request, build_opener, HTTPRedirectHandler
from urllib.error import HTTPError

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None

root = Path('/srv/sites/aan-newsletter/config')
if not sys.stdin.isatty() or os.getuid() != 0:
    sys.exit('Run with sudo in an interactive terminal on staging.')
if not root.is_dir():
    sys.exit('Install the isolated worker first.')
key = getpass.getpass('Resend sending key restricted to runeward.io: ').strip()
webhook = getpass.getpass('Resend webhook signing secret (whsec_…): ').strip()
if not key.startswith('re_') or not webhook.startswith('whsec_'):
    sys.exit('Both credentials are required. No settings changed.')
body = {'from': 'All About Netherlands <hello@runeward.io>', 'to': ['delivered@resend.dev'],
        'subject': 'All About Netherlands sender verification', 'text': 'Newsletter setup test.'}
request = Request('https://api.resend.com/emails', data=json.dumps(body).encode(),
                  headers={'Authorization': 'Bearer '+key, 'Content-Type': 'application/json',
                           'User-Agent': 'AllAboutNetherlands/1.0'})
try:
    with build_opener(NoRedirect).open(request, timeout=15) as result:
        if not json.load(result).get('id'):
            sys.exit('No test receipt. No settings changed.')
except HTTPError as error:
    sys.exit(f'Resend refused the sender test (HTTP {error.code}). Check domain verification and key access.')
except Exception:
    sys.exit('Could not verify the sender. No settings changed.')
with tempfile.NamedTemporaryFile(dir=root, mode='w', delete=False) as out:
    json.dump({'key':key,'webhook':webhook}, out)
    os.fchown(out.fileno(),0,10001)
    os.fchmod(out.fileno(),0o640)
os.replace(out.name, root/'resend.json')
print('Resend accepted the test for hello@runeward.io. The worker will pick up the key automatically.')
