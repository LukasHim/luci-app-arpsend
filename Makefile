include $(TOPDIR)/rules.mk

PKG_NAME:=luci-app-arpsend
PKG_VERSION:=1.0.0
PKG_RELEASE:=1
PKG_LICENSE:=GPL-2.0-only

PKG_BUILD_DIR:=$(BUILD_DIR)/$(PKG_NAME)-$(PKG_VERSION)

include $(INCLUDE_DIR)/package.mk

define Package/luci-app-arpsend
  SECTION:=luci
  CATEGORY:=LuCI
  SUBMENU:=3. Applications
  TITLE:=LuCI ARP reply sender and IPv4 scanner
  DEPENDS:=+luci-base +rpcd-mod-file
endef

define Package/luci-app-arpsend/description
  LuCI application to send crafted ARP replies on a chosen interface
  (spoof / ban mode) and to ARP-scan the IPv4 subnet of that interface.
endef

define Build/Prepare
	mkdir -p $(PKG_BUILD_DIR)
	$(CP) ./src/* $(PKG_BUILD_DIR)/
endef

define Build/Compile
	$(TARGET_CC) $(TARGET_CFLAGS) -Wall -o $(PKG_BUILD_DIR)/arpsend $(PKG_BUILD_DIR)/arpsend.c $(TARGET_LDFLAGS)
endef

define Package/luci-app-arpsend/install
	$(INSTALL_DIR) $(1)/usr/sbin
	$(INSTALL_BIN) $(PKG_BUILD_DIR)/arpsend $(1)/usr/sbin/arpsend
	$(INSTALL_DIR) $(1)/usr/share/luci/menu.d
	$(INSTALL_DATA) ./root/usr/share/luci/menu.d/luci-app-arpsend.json $(1)/usr/share/luci/menu.d/
	$(INSTALL_DIR) $(1)/usr/share/rpcd/acl.d
	$(INSTALL_DATA) ./root/usr/share/rpcd/acl.d/luci-app-arpsend.json $(1)/usr/share/rpcd/acl.d/
	$(INSTALL_DIR) $(1)/www/luci-static/resources/view/arpsend
	$(INSTALL_DATA) ./htdocs/luci-static/resources/view/arpsend/main.js $(1)/www/luci-static/resources/view/arpsend/
endef

define Package/luci-app-arpsend/postinst
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || {
	rm -f /tmp/luci-indexcache*
	rm -rf /tmp/luci-modulecache 2>/dev/null
}
exit 0
endef

define Package/luci-app-arpsend/prerm
#!/bin/sh
[ -n "$${IPKG_INSTROOT}" ] || killall arpsend 2>/dev/null
exit 0
endef

$(eval $(call BuildPackage,luci-app-arpsend))
