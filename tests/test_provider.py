import json
import time
import unittest

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa

from server.plan import ISSUER, PlanError
from server.provider import OpenAIPlan, read_summary


class IdentityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.key = rsa.generate_private_key(public_exponent=65537, key_size=2048)

    def setUp(self):
        jwk = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(self.key.public_key()))
        jwk.update(kid="test-key", alg="RS256")
        def handle(req):
            if req.url.path.endswith("openid-configuration"):
                return httpx.Response(200, json={"issuer":ISSUER,"jwks_uri":ISSUER+"/keys"})
            return httpx.Response(200, json={"keys":[jwk]})
        self.provider=OpenAIPlan(httpx.Client(transport=httpx.MockTransport(handle)))
        self.claims=dict(iss=ISSUER, sub="person", aud="client", nonce="nonce",
                         iat=int(time.time()), exp=int(time.time())+3600)

    def verify(self):
        token=jwt.encode(self.claims,self.key,algorithm="RS256",headers={"kid":"test-key"})
        return self.provider.identify(token,"client","nonce")

    def test_seconds_of_clock_skew(self):
        self.claims["iat"] += 3
        self.assertEqual(self.verify(),"person")

    def test_nonce_required(self):
        del self.claims["nonce"]
        with self.assertRaisesRegex(PlanError,"nonce"):
            self.verify()

    def test_client_issuer_expiry_and_nonce(self):
        for key,value in [("iss","another-issuer"),("aud","another-client"),("exp",0),("nonce","another-nonce")]:
            with self.subTest(key=key):
                previous=self.claims[key];self.claims[key]=value
                with self.assertRaises(PlanError): self.verify()
                self.claims[key]=previous

    def test_only_completed_stream_is_displayed(self):
        delta='data: {"type":"response.output_text.delta","delta":"partial"}'
        with self.assertRaises(PlanError): read_summary([delta,""])
        event=dict(type="response.completed",response=dict(status="completed",output=[
            dict(type="message",content=[dict(type="output_text",text="완료")])]))
        self.assertEqual(read_summary(["data: "+json.dumps(event),""]),"완료")
        with self.assertRaises(PlanError) as err:
            read_summary(['data: {"type":"response.failed","response":{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}}',""])
        self.assertEqual(err.exception.status,429)
