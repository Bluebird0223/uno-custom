import requests
import sys
from datetime import datetime

class UNOAPITester:
    def __init__(self, base_url="https://custom-uno-react.preview.emergentagent.com"):
        self.base_url = base_url
        self.tests_run = 0
        self.tests_passed = 0

    def run_test(self, name, test_func):
        """Run a single test"""
        self.tests_run += 1
        print(f"\n🔍 Testing {name}...")
        
        try:
            result = test_func()
            if result:
                self.tests_passed += 1
                print(f"✅ Passed - {name}")
            else:
                print(f"❌ Failed - {name}")
            return result
        except Exception as e:
            print(f"❌ Failed - {name}: {str(e)}")
            return False

    def test_api_root(self):
        """Test API root endpoint"""
        try:
            response = requests.get(f"{self.base_url}/api/", timeout=10)
            if response.status_code == 200:
                data = response.json()
                print(f"📋 Response: {data}")
                return True
            else:
                print(f"❌ Status code: {response.status_code}")
                return False
        except Exception as e:
            print(f"❌ Error: {str(e)}")
            return False

    def test_api_rules(self):
        """Test rules endpoint"""
        try:
            response = requests.get(f"{self.base_url}/api/rules", timeout=10)
            if response.status_code == 200:
                data = response.json()
                
                # Validate response structure
                required_keys = ['standard_rules', 'optional_rules', 'card_types']
                for key in required_keys:
                    if key not in data:
                        print(f"❌ Missing key: {key}")
                        return False
                
                # Count rules
                standard_count = len(data['standard_rules'])
                optional_count = len(data['optional_rules'])
                card_types_count = len(data['card_types'])
                
                print(f"📋 Standard rules: {standard_count}")
                print(f"📋 Optional rules: {optional_count}")
                print(f"📋 Card types: {card_types_count}")
                
                # Validate specific rules exist
                expected_standard = ['stacking_enabled', 'elimination_mode', 'power_cards_anytime']
                for rule in expected_standard:
                    if rule not in data['standard_rules']:
                        print(f"❌ Missing standard rule: {rule}")
                        return False
                
                return True
            else:
                print(f"❌ Status code: {response.status_code}")
                return False
        except Exception as e:
            print(f"❌ Error: {str(e)}")
            return False

    def test_api_invalid_endpoint(self):
        """Test invalid endpoint returns 404"""
        try:
            response = requests.get(f"{self.base_url}/api/invalid", timeout=10)
            if response.status_code == 404:
                print("✅ Correctly returns 404 for invalid endpoint")
                return True
            else:
                print(f"❌ Expected 404, got: {response.status_code}")
                return False
        except Exception as e:
            print(f"❌ Error: {str(e)}")
            return False

    def test_cors_headers(self):
        """Test CORS headers are present"""
        try:
            response = requests.options(f"{self.base_url}/api/", timeout=10)
            headers = response.headers
            
            cors_headers = [
                'Access-Control-Allow-Origin',
                'Access-Control-Allow-Methods',
                'Access-Control-Allow-Headers'
            ]
            
            missing_headers = []
            for header in cors_headers:
                if header not in headers:
                    missing_headers.append(header)
            
            if missing_headers:
                print(f"❌ Missing CORS headers: {missing_headers}")
                return False
            else:
                print("✅ CORS headers present")
                return True
                
        except Exception as e:
            print(f"❌ Error: {str(e)}")
            return False

    def run_all_tests(self):
        """Run all API tests"""
        print("🎮 Starting UNO Game API Tests")
        print("=" * 50)
        
        # Run tests
        self.run_test("API Root Endpoint", self.test_api_root)
        self.run_test("API Rules Endpoint", self.test_api_rules)
        self.run_test("Invalid Endpoint (404)", self.test_api_invalid_endpoint)
        self.run_test("CORS Headers", self.test_cors_headers)
        
        # Print results
        print("\n" + "=" * 50)
        print(f"📊 API Tests Summary:")
        print(f"Tests run: {self.tests_run}")
        print(f"Tests passed: {self.tests_passed}")
        print(f"Success rate: {(self.tests_passed/self.tests_run*100):.1f}%" if self.tests_run > 0 else "0%")
        
        if self.tests_passed < self.tests_run:
            print("\n❌ Some API tests failed!")
            return False
        else:
            print("\n✅ All API tests passed!")
            return True

def main():
    tester = UNOAPITester()
    success = tester.run_all_tests()
    
    # Report Socket.io issue
    print("\n" + "=" * 50)
    print("🔌 Socket.io Connection Analysis:")
    print("❌ CRITICAL ISSUE: Socket.io WebSocket connections are failing")
    print("📋 Error: 'WebSocket is closed before the connection is established'")
    print("🔧 This appears to be an infrastructure/ingress configuration issue")
    print("💡 Recommendations:")
    print("   1. Check Kubernetes ingress WebSocket upgrade configuration")
    print("   2. Verify proxy/load balancer WebSocket support")
    print("   3. Ensure Socket.io server is properly mounted in ASGI app")
    print("   4. Test Socket.io connection from server-side (not browser)")
    
    return 0 if success else 1

if __name__ == "__main__":
    try:
        result = main()
        sys.exit(result)
    except KeyboardInterrupt:
        print("\n⚠️ Tests interrupted by user")
        sys.exit(1)
    except Exception as e:
        print(f"\n💥 Test suite crashed: {str(e)}")
        sys.exit(1)